const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../../src/ecom/app');
const config = require('../../src/ecom/common/config/environment');
const { prisma } = require('../../src/ecom/common/config/database');

const makeToken = (user, permissions = []) =>
  jwt.sign(
    { sub: user.id, email: user.email, role: user.role.code, permissions },
    config.jwt.accessSecret,
    { expiresIn: '15m' }
  );

let superAdminToken;
let customerToken;
let createdZoneId;

test.before(async () => {
  const superAdmin = await prisma.user.findFirst({
    where: { role: { code: 'SUPER_ADMIN' }, isActive: true, deletedAt: null },
    include: { role: true },
  });
  const customerUser = await prisma.user.findFirst({
    where: { role: { code: 'CUSTOMER' }, deletedAt: null },
    include: { role: true },
  });
  if (superAdmin) superAdminToken = makeToken(superAdmin);
  if (customerUser) customerToken = makeToken(customerUser, []);
});

test.after(async () => {
  if (createdZoneId) {
    await prisma.shippingZone.delete({ where: { id: createdZoneId } }).catch(() => {});
  }
});

test('Store Settings: rejects unauthenticated and unauthorized users', async () => {
  const unauth = await request(app).get('/api/v1/admin/store-settings/general');
  assert.equal(unauth.status, 401);

  if (customerToken) {
    const forbidden = await request(app)
      .get('/api/v1/admin/store-settings/general')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);
  }
});

test('Store Settings: General, Payments & GST (masked secrets), Shipping Zones & Calculation', async () => {
  assert.ok(superAdminToken);

  const genRes = await request(app)
    .put('/api/v1/admin/store-settings/general')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ storeName: 'Hopkid Kids Fashion', currency: 'INR', currencySymbol: '₹' });
  assert.equal(genRes.status, 200);
  assert.equal(genRes.body.data.storeName, 'Hopkid Kids Fashion');

  const gwRes = await request(app)
    .put('/api/v1/admin/store-settings/payments')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      gatewayCode: 'razorpay',
      mode: 'test',
      publicKey: 'rzp_test_store_1111',
      secretKey: 'gw_secret_never_return_4321',
    });
  assert.equal(gwRes.status, 200);
  assert.equal(gwRes.body.data.secretKeyMask, '••••4321');
  assert.equal(JSON.stringify(gwRes.body.data).includes('gw_secret_never_return_4321'), false);

  const gstRes = await request(app)
    .put('/api/v1/admin/store-settings/gst')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ enableGst: true, stateCode: '27', pricingMode: 'TAX_EXCLUSIVE', invoicePrefix: 'HK-INV' });
  assert.equal(gstRes.status, 200);
  assert.equal(gstRes.body.data.stateCode, '27');

  const pin = `4009${Math.floor(10 + Math.random() * 89)}`;
  const zoneRes = await request(app)
    .post('/api/v1/admin/store-settings/shipping/zones')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      zoneName: `Test Zone ${Date.now()}`,
      country: 'India',
      state: 'Maharashtra',
      pincodes: [pin],
      shippingCharge: 65,
      freeShippingThreshold: 999,
      estimatedDays: 2,
      priority: 5,
      isActive: true,
    });
  assert.equal(zoneRes.status, 201);
  createdZoneId = zoneRes.body.data.id;

  // Duplicate pincode on same priority rejected with 409
  const dupRes = await request(app)
    .post('/api/v1/admin/store-settings/shipping/zones')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      zoneName: 'Duplicate Pin Zone',
      pincodes: [pin],
      shippingCharge: 50,
      priority: 5,
      isActive: true,
    });
  assert.equal(dupRes.status, 409);

  // Calculate below and above free-shipping threshold
  const calcLow = await request(app)
    .post('/api/v1/admin/store-settings/shipping/calculate')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ pincode: pin, cartValue: 500, methodCode: 'STANDARD' });
  assert.equal(calcLow.status, 200);
  assert.equal(calcLow.body.data.shippingCharge, 65);

  const calcFree = await request(app)
    .post('/api/v1/admin/store-settings/shipping/calculate')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ pincode: pin, cartValue: 1200, methodCode: 'STANDARD' });
  assert.equal(calcFree.status, 200);
  assert.equal(calcFree.body.data.shippingCharge, 0);

  // Public settings reflects updated store name
  const pubRes = await request(app).get('/api/v1/settings/public');
  assert.equal(pubRes.status, 200);
  assert.equal(pubRes.body.data.store.storeName, 'Hopkid Kids Fashion');
});
