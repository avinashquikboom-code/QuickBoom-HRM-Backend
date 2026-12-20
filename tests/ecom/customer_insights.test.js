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

test('Customer Insights: rejects unauthenticated requests with 401', async () => {
  const res = await request(app).get('/api/v1/reports/customer-insights/overview');
  assert.equal(res.status, 401);
});

test('Customer Insights: all 13 endpoints return live analytics and CSV export', async () => {
  const token = await getAdminToken();

  const [ov, acq, ret, coh, ltv, seg, segCust, top, beh, geo, ch, eng, csv] = await Promise.all([
    request(app).get('/api/v1/reports/customer-insights/overview').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/acquisition').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/retention').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/cohorts').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/lifetime-value').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/segments').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/segments/HIGH_VALUE/customers').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/top-customers').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/behavior').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/geography').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/channels').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/engagement-audiences').set('Authorization', `Bearer ${token}`),
    request(app).get('/api/v1/reports/customer-insights/export').set('Authorization', `Bearer ${token}`),
  ]);

  assert.equal(ov.status, 200);
  assert.ok('totalCustomers' in ov.body.data.metrics);
  assert.equal(acq.status, 200);
  assert.equal(ret.status, 200);
  assert.equal(coh.status, 200);
  assert.equal(ltv.status, 200);
  assert.equal(seg.status, 200);
  assert.equal(segCust.status, 200);
  assert.equal(top.status, 200);
  assert.equal(beh.status, 200);
  assert.equal(geo.status, 200);
  assert.equal(ch.status, 200);
  assert.equal(eng.status, 200);
  assert.equal(csv.status, 200);
  assert.match(csv.text, /Customer ID,Customer Name,Phone,Email/);
});
