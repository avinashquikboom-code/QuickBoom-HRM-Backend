const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../src/ecom/app');
const { prisma } = require('../../src/ecom/common/config/database');

async function getAdminToken() {
  const res = await request(app).post('/api/v1/auth/login').send({
    email: process.env.SEED_ADMIN_EMAIL || 'admin@hopkid.com',
    password: process.env.SEED_ADMIN_PASSWORD || '123456',
  });
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

test('Coupons Engine: rejects unauthenticated stats request with 401', async () => {
  const res = await request(app).get('/api/v1/ecommerce/coupons/stats');
  assert.equal(res.status, 401);
});

test('Coupons Engine: CRUD, duplicate prevention, validation, atomic redeem, analytics & safe delete', async () => {
  const token = await getAdminToken();
  const suffix = Date.now();
  const code = `HOPTEST${suffix}`;
  const now = new Date();
  const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  let couponId = null;
  let dupId = null;

  try {
    // 1. Create Percentage Coupon with Max Cap & Usage Limit 1
    const cRes = await request(app)
      .post('/api/v1/ecommerce/coupons')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `Test Offer ${suffix}`,
        code,
        type: 'PERCENTAGE',
        status: 'ACTIVE',
        discountValue: 20,
        maxDiscountAmount: 250,
        minOrderAmount: 500,
        usageLimit: 1,
        channels: ['ECOM_WEB', 'ECOM_APP'],
        startsAt: now.toISOString(),
        endsAt: nextMonth.toISOString(),
      });
    assert.equal(cRes.status, 201);
    couponId = cRes.body.data.id;

    // 2. Duplicate Code Prevention
    const dupCodeRes = await request(app)
      .post('/api/v1/ecommerce/coupons')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Duplicate Code',
        code,
        type: 'FIXED',
        discountValue: 50,
        startsAt: now.toISOString(),
        endsAt: nextMonth.toISOString(),
      });
    assert.equal(dupCodeRes.status, 409);

    // 3. Validate on ECOM_WEB (20% of 2000 = 400 -> capped at 250) and reject on POS
    const valOk = await request(app)
      .post('/api/v1/ecommerce/coupons/validate')
      .send({ code, cartSubtotal: 2000, channel: 'ECOM_WEB' });
    assert.equal(valOk.status, 200);
    assert.equal(valOk.body.data.discountTotal, 250);

    const valPos = await request(app)
      .post('/api/v1/ecommerce/coupons/validate')
      .send({ code, cartSubtotal: 2000, channel: 'POS' });
    assert.equal(valPos.status, 400);

    // 4. Atomic Redeem (1st succeeds, 2nd fails due to usageLimit=1)
    const red1 = await request(app)
      .post('/api/v1/ecommerce/coupons/redeem')
      .set('Authorization', `Bearer ${token}`)
      .send({ code, cartSubtotal: 2000, channel: 'ECOM_WEB' });
    assert.equal(red1.status, 200);
    assert.equal(red1.body.data.discountTotal, 250);

    const red2 = await request(app)
      .post('/api/v1/ecommerce/coupons/redeem')
      .set('Authorization', `Bearer ${token}`)
      .send({ code, cartSubtotal: 2000, channel: 'ECOM_WEB' });
    assert.equal(red2.status, 400);

    // 5. Safe Delete Blocked after Redemption
    const delBlocked = await request(app)
      .delete(`/api/v1/ecommerce/coupons/${couponId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(delBlocked.status, 400);

    // 6. Stats, Redemptions, Analytics, Duplicate
    const [stRes, rdRes, anRes, dpRes] = await Promise.all([
      request(app).get('/api/v1/ecommerce/coupons/stats').set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/v1/ecommerce/coupons/${couponId}/redemptions`).set('Authorization', `Bearer ${token}`),
      request(app).get(`/api/v1/ecommerce/coupons/${couponId}/analytics`).set('Authorization', `Bearer ${token}`),
      request(app).post(`/api/v1/ecommerce/coupons/${couponId}/duplicate`).set('Authorization', `Bearer ${token}`),
    ]);
    assert.equal(stRes.status, 200);
    assert.equal(rdRes.status, 200);
    assert.equal(rdRes.body.data.length, 1);
    assert.equal(anRes.status, 200);
    assert.equal(anRes.body.data.totalDiscountGiven, 250);
    assert.equal(dpRes.status, 201);
    dupId = dpRes.body.data.id;
  } finally {
    if (couponId) {
      await prisma.couponRedemption.deleteMany({ where: { offerId: couponId } }).catch(() => {});
      await prisma.offer.deleteMany({ where: { id: couponId } }).catch(() => {});
    }
    if (dupId) {
      await prisma.offer.deleteMany({ where: { id: dupId } }).catch(() => {});
    }
  }
});
