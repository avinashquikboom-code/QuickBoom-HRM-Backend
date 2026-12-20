const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/ecom/app');
const config = require('../../src/ecom/common/config/environment');
const { prisma } = require('../../src/ecom/common/config/database');
const auditLogService = require('../../src/ecom/common/audit/auditLog.service');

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
let superAdminToken;
let customerToken;

test.before(async () => {
  superAdminUser = await prisma.user.findFirst({
    where: { role: { code: 'SUPER_ADMIN' }, isActive: true, deletedAt: null },
    include: { role: true },
  });
  const customerUser = await prisma.user.findFirst({
    where: { role: { code: 'CUSTOMER' }, deletedAt: null },
    include: { role: true },
  });
  if (superAdminUser) superAdminToken = makeToken(superAdminUser);
  if (customerUser) customerToken = makeToken(customerUser, []);
});

test('Audit Logs: rejects unauthenticated and unauthorized requests', async () => {
  const unauth = await request(app).get('/api/v1/admin/ecommerce/audit-logs');
  assert.equal(unauth.status, 401);

  if (customerToken) {
    const forbidden = await request(app)
      .get('/api/v1/admin/ecommerce/audit-logs')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);

    const exportForbidden = await request(app)
      .get('/api/v1/admin/ecommerce/audit-logs/export')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(exportForbidden.status, 403);
  }
});

test('Audit Logs: append-only (no DELETE/PATCH routes)', async () => {
  assert.ok(superAdminToken);
  const delRes = await request(app)
    .delete('/api/v1/admin/ecommerce/audit-logs/some-id')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(delRes.status, 404);
});

test('Audit Logs: sanitizes secrets, captures before/after diffs, filters, paginates, stats & CSV export', async () => {
  assert.ok(superAdminToken);

  const created = await auditLogService.record({
    actorId: superAdminUser.id,
    actor: {
      id: superAdminUser.id,
      fullName: superAdminUser.fullName,
      email: superAdminUser.email,
      role: 'SUPER_ADMIN',
    },
    action: 'PRODUCT_UPDATED',
    module: 'Products',
    entityType: 'Product',
    entityId: 'test-prod-audit-1',
    description: 'Updated product price',
    beforeData: { basePrice: 999, apiKey: 'secret-should-redact' },
    afterData: { basePrice: 1199, apiKey: 'new-secret-should-redact' },
    metadata: { password: 'plaintext-password', safeNote: 'ok' },
    useDiff: true,
  });

  assert.ok(created);
  assert.equal(created.beforeData.basePrice, 999);
  assert.equal(created.afterData.basePrice, 1199);
  assert.equal(created.metadata.password, '[REDACTED]');
  assert.equal(JSON.stringify(created).includes('plaintext-password'), false);
  assert.equal(JSON.stringify(created).includes('secret-should-redact'), false);

  const listRes = await request(app)
    .get('/api/v1/admin/ecommerce/audit-logs?module=Products&page=1&limit=10')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(listRes.status, 200);
  assert.ok(Array.isArray(listRes.body.data));
  assert.ok(listRes.body.data.some((r) => r.id === created.id));
  assert.ok(listRes.body.meta.total >= 1);

  const detailRes = await request(app)
    .get(`/api/v1/admin/ecommerce/audit-logs/${created.id}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.data.beforeData.basePrice, 999);
  assert.equal(detailRes.body.data.afterData.basePrice, 1199);

  const statsRes = await request(app)
    .get('/api/v1/admin/audit-logs/stats')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(statsRes.status, 200);
  assert.ok(typeof statsRes.body.data.totalActivities === 'number');
  assert.ok(Array.isArray(statsRes.body.data.modules));

  const filtersRes = await request(app)
    .get('/api/v1/admin/audit-logs/filters')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(filtersRes.status, 200);
  assert.ok(Array.isArray(filtersRes.body.data.modules));
  assert.ok(Array.isArray(filtersRes.body.data.actions));
  assert.ok(Array.isArray(filtersRes.body.data.users));

  const userFilterRes = await request(app)
    .get(`/api/v1/admin/audit-logs?userId=${superAdminUser.id}&search=test-prod-audit-1&limit=50`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(userFilterRes.status, 200);
  assert.ok(userFilterRes.body.data.some((r) => r.id === created.id));

  const csvRes = await request(app)
    .get('/api/v1/admin/ecommerce/audit-logs/export?module=Products')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /text\/csv/);
  assert.match(csvRes.text, /PRODUCT_UPDATED/);
});
