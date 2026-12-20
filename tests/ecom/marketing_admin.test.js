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

test('Marketing Admin: rejects unauthenticated requests with 401', async () => {
  const [cRes, nRes, tRes] = await Promise.all([
    request(app).get('/api/v1/admin/marketing/campaigns'),
    request(app).get('/api/v1/admin/marketing/notifications'),
    request(app).get('/api/v1/admin/marketing/templates'),
  ]);
  assert.equal(cRes.status, 401);
  assert.equal(nRes.status, 401);
  assert.equal(tRes.status, 401);
});

test('Marketing Admin: campaigns lifecycle, public active endpoint, templates & notifications', async () => {
  const token = await getAdminToken();
  const suffix = Date.now();
  let campaignId = null;
  let dupCampaignId = null;
  let templateId = null;
  let notifId = null;

  try {
    // 1. Create Draft Campaign (must NOT appear on public active endpoint)
    const cRes = await request(app)
      .post('/api/v1/admin/marketing/campaigns')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `Summer Fest ${suffix}`,
        campaignCode: `CMP-${suffix}`,
        campaignType: 'SEASONAL',
        destinationType: 'WEBSITE_URL',
        destinationUrl: '/shop',
        platforms: ['BOTH'],
        status: 'DRAFT',
        assets: [{ platform: 'BOTH', deviceType: 'DESKTOP', imageUrl: '/uploads/campaigns/test.png' }],
      });
    assert.equal(cRes.status, 201);
    campaignId = cRes.body.data.id;

    const pubDraftCheck = await request(app).get('/api/v1/marketing/campaigns/active');
    assert.equal(pubDraftCheck.status, 200);
    assert.ok(!pubDraftCheck.body.data.some((c) => c.id === campaignId));

    // 2. Publish Campaign -> appears on public active endpoint
    const pubRes = await request(app)
      .patch(`/api/v1/admin/marketing/campaigns/${campaignId}/publish`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(pubRes.status, 200);
    assert.equal(pubRes.body.data.status, 'ACTIVE');

    const pubActiveCheck = await request(app).get('/api/v1/marketing/campaigns/active?platform=WEBSITE');
    assert.equal(pubActiveCheck.status, 200);
    assert.ok(pubActiveCheck.body.data.some((c) => c.id === campaignId));

    // 3. Pause, Duplicate, Archive
    const pauseRes = await request(app)
      .patch(`/api/v1/admin/marketing/campaigns/${campaignId}/pause`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(pauseRes.status, 200);
    assert.equal(pauseRes.body.data.status, 'PAUSED');

    const dupRes = await request(app)
      .post(`/api/v1/admin/marketing/campaigns/${campaignId}/duplicate`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dupRes.status, 201);
    dupCampaignId = dupRes.body.data.id;

    // 4. Notification Template CRUD + Preview
    const tplRes = await request(app)
      .post('/api/v1/admin/marketing/templates')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `Promo Template ${suffix}`,
        category: 'PROMOTIONAL',
        channel: 'EMAIL',
        subject: 'Hi {{customer_name}}, save with {{discount_code}}',
        body: 'Hello {{customer_name}}, enjoy your discount!',
      });
    assert.equal(tplRes.status, 201);
    templateId = tplRes.body.data.id;

    const prevRes = await request(app)
      .post(`/api/v1/admin/marketing/templates/${templateId}/preview`)
      .set('Authorization', `Bearer ${token}`)
      .send({ customer_name: 'Aarav', discount_code: 'KID20' });
    assert.equal(prevRes.status, 200);
    assert.match(prevRes.body.data.subject, /Aarav/);

    // 5. Notification Campaign Create, Schedule, Cancel, Analytics & Export
    const nRes = await request(app)
      .post('/api/v1/admin/marketing/notifications')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: `Push & Email Blast ${suffix}`,
        channelType: 'BOTH',
        audienceType: 'ALL_ELIGIBLE',
        channels: [
          { channel: 'EMAIL', subject: 'Hello {{customer_name}}', body: 'Email body', templateId },
          { channel: 'PUSH', title: 'New Drop!', body: 'Check out Hopkid!' },
        ],
      });
    assert.equal(nRes.status, 201);
    notifId = nRes.body.data.id;

    const futureIso = new Date(Date.now() + 3600 * 1000).toISOString();
    const schedRes = await request(app)
      .post(`/api/v1/admin/marketing/notifications/${notifId}/schedule`)
      .set('Authorization', `Bearer ${token}`)
      .send({ scheduledAt: futureIso });
    assert.equal(schedRes.status, 200);
    assert.equal(schedRes.body.data.status, 'SCHEDULED');

    const cancelRes = await request(app)
      .patch(`/api/v1/admin/marketing/notifications/${notifId}/cancel`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.status, 'CANCELLED');

    const csvRes = await request(app)
      .get('/api/v1/admin/marketing/notifications/export')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /ID,Name,Channel,Audience,Status/);
  } finally {
    if (notifId) await prisma.notificationCampaign.deleteMany({ where: { id: notifId } }).catch(() => {});
    if (templateId) await prisma.notificationTemplate.deleteMany({ where: { id: templateId } }).catch(() => {});
    if (campaignId) await prisma.marketingCampaign.deleteMany({ where: { id: campaignId } }).catch(() => {});
    if (dupCampaignId) await prisma.marketingCampaign.deleteMany({ where: { id: dupCampaignId } }).catch(() => {});
  }
});
