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

test('Banners: rejects unauthenticated stats request with 401', async () => {
  const res = await request(app).get('/api/v1/ecommerce/banners/stats');
  assert.equal(res.status, 401);
});

test('Banners: CRUD, stats, reorder, duplicate & storefront responsive/channel filtering', async () => {
  const token = await getAdminToken();
  const suffix = Date.now();
  let bannerId = null;
  let dupId = null;

  try {
    // 1. Create Draft Banner (must NOT appear on storefront)
    const createRes = await request(app)
      .post('/api/v1/ecommerce/banners')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: `Hero Banner ${suffix}`,
        subtitle: 'New Season',
        internalName: `hero_${suffix}`,
        desktopImageUrl: '/uploads/banners/desktop.png',
        mobileImageUrl: '/uploads/banners/mobile.png',
        placement: 'HOME_HERO',
        redirectType: 'URL',
        linkUrl: '/shop',
        status: 'DRAFT',
        websiteVisible: true,
        appVisible: false,
      });
    assert.equal(createRes.status, 201);
    bannerId = createRes.body.data.id;

    const sfDraft = await request(app).get('/api/v1/storefront/banners?channel=WEBSITE&placement=HOME_HERO');
    assert.equal(sfDraft.status, 200);
    assert.ok(!sfDraft.body.data.some((b) => b.id === bannerId));

    // 2. Publish Banner -> visible on WEBSITE, hidden on APP, resolves desktop vs mobile image
    const pubRes = await request(app)
      .patch(`/api/v1/ecommerce/banners/${bannerId}/status`)
      .set('Authorization', `Bearer ${token}`)
      .send({ status: 'PUBLISHED', isActive: true });
    assert.equal(pubRes.status, 200);

    const sfWeb = await request(app).get('/api/v1/storefront/banners?channel=WEBSITE&device=MOBILE');
    assert.equal(sfWeb.status, 200);
    const match = sfWeb.body.data.find((b) => b.id === bannerId);
    assert.ok(match);
    assert.equal(match.resolvedImageUrl, '/uploads/banners/mobile.png');
    assert.equal(match.internalName, undefined);

    const sfApp = await request(app).get('/api/v1/storefront/banners?channel=APP');
    assert.equal(sfApp.status, 200);
    assert.ok(!sfApp.body.data.some((b) => b.id === bannerId));

    // 3. Duplicate, Reorder, Stats & Delete
    const dupRes = await request(app)
      .post(`/api/v1/ecommerce/banners/${bannerId}/duplicate`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(dupRes.status, 201);
    dupId = dupRes.body.data.id;

    const reordRes = await request(app)
      .patch('/api/v1/ecommerce/banners/reorder')
      .set('Authorization', `Bearer ${token}`)
      .send({ bannerIds: [dupId, bannerId] });
    assert.equal(reordRes.status, 200);

    const stRes = await request(app)
      .get('/api/v1/ecommerce/banners/stats')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(stRes.status, 200);
    assert.ok(stRes.body.data.totalBanners >= 2);
  } finally {
    if (bannerId) await prisma.banner.deleteMany({ where: { id: bannerId } }).catch(() => {});
    if (dupId) await prisma.banner.deleteMany({ where: { id: dupId } }).catch(() => {});
  }
});
