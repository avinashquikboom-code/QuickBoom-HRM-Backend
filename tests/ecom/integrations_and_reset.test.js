const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/ecom/app');
const config = require('../../src/ecom/common/config/environment');
const { prisma } = require('../../src/ecom/common/config/database');

const makeToken = (user, permissions = []) =>
  jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role.code,
      permissions,
    },
    config.jwt.accessSecret,
    { expiresIn: '15m' }
  );

let superAdminUser;
let adminUser;
let customerUser;
let superAdminToken;
let adminToken;
let customerToken;

test.before(async () => {
  superAdminUser = await prisma.user.findFirst({
    where: { role: { code: 'SUPER_ADMIN' }, isActive: true, deletedAt: null },
    include: { role: true },
  });
  adminUser = await prisma.user.findFirst({
    where: { role: { code: 'ADMIN' }, isActive: true, deletedAt: null },
    include: { role: { include: { permissions: { include: { permission: true } } } } },
  });
  customerUser = await prisma.user.findFirst({
    where: { role: { code: 'CUSTOMER' }, deletedAt: null },
    include: { role: true },
  });

  if (superAdminUser) {
    superAdminToken = makeToken(superAdminUser);
  }
  if (adminUser) {
    const perms = adminUser.role.permissions.map((rp) => rp.permission.code);
    adminToken = makeToken(adminUser, perms);
  }
  if (customerUser) {
    customerToken = makeToken(customerUser, []);
  }
});

test('Integrations: rejects unauthenticated and unauthorized users', async () => {
  const unauth = await request(app).get('/api/v1/admin/ecommerce/integrations');
  assert.equal(unauth.status, 401);

  if (customerToken) {
    const forbidden = await request(app)
      .get('/api/v1/admin/ecommerce/integrations')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);
  }
});

test('Integrations: lists providers, configures with masked secrets, tests, and toggles status', async () => {
  assert.ok(superAdminToken, 'SUPER_ADMIN seed user must exist');

  const listRes = await request(app)
    .get('/api/v1/admin/ecommerce/integrations')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(listRes.status, 200);
  assert.equal(listRes.body.success, true);
  assert.ok(listRes.body.data.items.some((i) => i.provider === 'razorpay'));

  const cfgRes = await request(app)
    .put('/api/v1/admin/ecommerce/integrations/razorpay')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      environment: 'test',
      isEnabled: true,
      config: {
        keyId: 'rzp_test_hopkid_1234',
        secretKey: 'super_secret_key_9876',
      },
    });
  assert.equal(cfgRes.status, 200);
  assert.equal(cfgRes.body.data.publicConfig.keyId, 'rzp_test_hopkid_1234');
  assert.equal(cfgRes.body.data.secretMasks.secretKey, '••••9876');
  assert.equal(JSON.stringify(cfgRes.body.data).includes('super_secret_key_9876'), false);

  const toggleRes = await request(app)
    .patch('/api/v1/admin/ecommerce/integrations/razorpay/status')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ isEnabled: false });
  assert.equal(toggleRes.status, 200);
  assert.equal(toggleRes.body.data.status, 'DISABLED');

  const testRes = await request(app)
    .post('/api/v1/admin/ecommerce/integrations/google_analytics/test')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.ok([200, 400].includes(testRes.status));
});

test('Data Reset: overview, dependency preview, RBAC, confirmation phrase, and safe execution', async () => {
  assert.ok(superAdminToken, 'SUPER_ADMIN seed user must exist');

  const overviewRes = await request(app)
    .get('/api/v1/admin/ecommerce/data-reset/overview')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(overviewRes.status, 200);
  assert.ok(Array.isArray(overviewRes.body.data.categories));
  assert.ok(overviewRes.body.data.protectedSummary);

  const previewRes = await request(app)
    .post('/api/v1/admin/ecommerce/data-reset/preview')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      scope: 'TEMPORARY_DATA',
      categories: ['temporary_data'],
    });
  assert.equal(previewRes.status, 200);
  assert.equal(previewRes.body.data.confirmationPhraseRequired, 'RESET HOPKID DATA');
  assert.ok('retainedRecords' in previewRes.body.data);

  // Non-SUPER_ADMIN cannot execute reset
  if (adminToken) {
    const adminExec = await request(app)
      .post('/api/v1/admin/ecommerce/data-reset/execute')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        scope: 'TEMPORARY_DATA',
        categories: ['temporary_data'],
        confirmationPhrase: 'RESET HOPKID DATA',
      });
    assert.equal(adminExec.status, 403);
  }

  // Wrong confirmation phrase rejected
  const badPhrase = await request(app)
    .post('/api/v1/admin/ecommerce/data-reset/execute')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      scope: 'TEMPORARY_DATA',
      categories: ['temporary_data'],
      confirmationPhrase: 'WRONG PHRASE',
    });
  assert.equal(badPhrase.status, 400);

  // Valid temporary_data reset executes and logs audit history
  const execRes = await request(app)
    .post('/api/v1/admin/ecommerce/data-reset/execute')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      scope: 'TEMPORARY_DATA',
      categories: ['temporary_data'],
      confirmationPhrase: 'RESET HOPKID DATA',
      backupVerified: false,
      idempotencyKey: `test-reset-${Date.now()}`,
    });
  assert.equal(execRes.status, 200);
  assert.equal(execRes.body.data.status, 'COMPLETED');
  assert.ok(execRes.body.data.auditReference.startsWith('RST-'));

  const historyRes = await request(app)
    .get('/api/v1/admin/ecommerce/data-reset/history')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(historyRes.status, 200);
  assert.ok(historyRes.body.data.some((op) => op.id === execRes.body.data.id));
});
