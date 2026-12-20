const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../src/ecom/app');

async function getAdminToken() {
  const res = await request(app).post('/api/v1/auth/login').send({
    email: process.env.SEED_ADMIN_EMAIL || 'admin@hopkid.com',
    password: process.env.SEED_ADMIN_PASSWORD || '123456',
  });
  assert.equal(res.status, 200);
  return res.body.data.accessToken;
}

test('Sales Reports: rejects unauthenticated requests with 401', async () => {
  const res = await request(app).get('/api/v1/reports/sales/overview');
  assert.equal(res.status, 401);
});

test('Sales Reports: overview, trends, channels, products, categories, payments, order-status, transactions & export', async () => {
  const token = await getAdminToken();

  const [ov, tr, ch, pr, cat, pay, st, tx, csv] = await Promise.all([
    request(app).get('/api/v1/reports/sales/overview').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/trends?granularity=daily').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/channels').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/products').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/categories').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/payments').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/order-status').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/transactions').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/sales/export').set('Authorization', `Bearer ${token}`),
  ]);

  assert.equal(ov.status, 200);
  assert.ok('grossSales' in ov.body.data.metrics);
  assert.ok('netSales' in ov.body.data.metrics);
  assert.equal(tr.status, 200);
  assert.ok(Array.isArray(tr.body.data));
  assert.equal(ch.status, 200);
  assert.equal(ch.body.data.length, 3);
  assert.equal(pr.status, 200);
  assert.equal(cat.status, 200);
  assert.equal(pay.status, 200);
  assert.equal(st.status, 200);
  assert.equal(tx.status, 200);
  assert.equal(csv.status, 200);
  assert.match(csv.text, /Order Number,Order Date,Customer,Channel/);
});
