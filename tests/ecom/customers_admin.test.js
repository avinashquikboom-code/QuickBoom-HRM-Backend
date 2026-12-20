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

test('Customers Admin: rejects unauthenticated requests with 401', async () => {
  const res = await request(app).get('/api/v1/admin/customers');
  assert.equal(res.status, 401);
});

test('Customers Admin: stats, directory, profile 360, status, loyalty, purchase history, activity & export', async () => {
  const token = await getAdminToken();
  const suffix = Date.now();
  const phone = `+9199${String(suffix).slice(-8)}`;

  const customer = await prisma.customer.create({
    data: {
      fullName: `Test Parent ${suffix}`,
      email: `parent.${suffix}@example.com`,
      phone,
      customerCode: `CUST-${suffix}`,
      loyaltyPoints: 150,
      addresses: {
        create: {
          label: 'Home',
          recipientName: `Test Parent ${suffix}`,
          phone,
          line1: '101 Kids Lane',
          city: 'Mumbai',
          state: 'Maharashtra',
          postalCode: '400001',
          isDefault: true,
        },
      },
      loyaltyTransactions: {
        create: {
          type: 'EARNED',
          points: 150,
          balanceAfter: 150,
          description: 'Welcome bonus',
        },
      },
    },
  });

  try {
    // 1. Stats
    const statsRes = await request(app)
      .get('/api/v1/admin/customers/stats')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(statsRes.status, 200);
    assert.ok(statsRes.body.data.totalCustomers >= 1);

    // 2. Directory list + search
    const listRes = await request(app)
      .get(`/api/v1/admin/customers?search=${encodeURIComponent(phone)}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.length, 1);
    assert.equal(listRes.body.data[0].id, customer.id);

    // 3. Profile Overview & Update
    const detailRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.loyaltyPoints, 150);

    const updRes = await request(app)
      .put(`/api/v1/admin/customers/${customer.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: `Updated Parent ${suffix}` });
    assert.equal(updRes.status, 200);
    assert.equal(updRes.body.data.fullName, `Updated Parent ${suffix}`);

    // 4. Status Deactivate requires reason, then Activate
    const badStatus = await request(app)
      .patch(`/api/v1/admin/customers/${customer.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: false });
    assert.equal(badStatus.status, 400);

    const deactRes = await request(app)
      .patch(`/api/v1/admin/customers/${customer.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: false, reason: 'Requested account pause' });
    assert.equal(deactRes.status, 200);
    assert.equal(deactRes.body.data.isActive, false);

    const actRes = await request(app)
      .patch(`/api/v1/admin/customers/${customer.id}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ isActive: true });
    assert.equal(actRes.status, 200);
    assert.equal(actRes.body.data.isActive, true);

    // 5. Addresses, Orders, Purchase History, Loyalty, Activity
    const addrRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/addresses`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(addrRes.status, 200);
    assert.equal(addrRes.body.data.length, 1);

    const ordRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/orders`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(ordRes.status, 200);

    const purRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/purchase-history`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(purRes.status, 200);
    assert.equal(purRes.body.data.totalPurchases, 0);

    const loyRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/loyalty`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(loyRes.status, 200);
    assert.equal(loyRes.body.data.totalEarned, 150);

    const loyTxRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/loyalty/transactions`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(loyTxRes.status, 200);
    assert.equal(loyTxRes.body.data.length, 1);

    const actHistRes = await request(app)
      .get(`/api/v1/admin/customers/${customer.id}/activity`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(actHistRes.status, 200);
    assert.ok(actHistRes.body.data.length >= 2);

    // 6. Export CSV
    const csvRes = await request(app)
      .get('/api/v1/admin/customers/export')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /Customer ID,Customer Code,Full Name/);
  } finally {
    await prisma.loyaltyTransaction.deleteMany({ where: { customerId: customer.id } }).catch(() => {});
    await prisma.customerAddress.deleteMany({ where: { customerId: customer.id } }).catch(() => {});
    await prisma.customer.deleteMany({ where: { id: customer.id } }).catch(() => {});
  }
});
