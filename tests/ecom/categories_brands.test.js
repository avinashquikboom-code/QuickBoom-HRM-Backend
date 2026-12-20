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
let rootCatId;
let subCatId;
let brandId;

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
  if (subCatId) await prisma.category.delete({ where: { id: subCatId } }).catch(() => {});
  if (rootCatId) await prisma.category.delete({ where: { id: rootCatId } }).catch(() => {});
  if (brandId) await prisma.brand.delete({ where: { id: brandId } }).catch(() => {});
});

test('Categories & Brands: rejects unauthorized access', async () => {
  assert.equal((await request(app).get('/api/v1/admin/categories')).status, 401);
  assert.equal((await request(app).get('/api/v1/admin/brands')).status, 401);
  if (customerToken) {
    assert.equal(
      (await request(app).get('/api/v1/admin/categories').set('Authorization', `Bearer ${customerToken}`)).status,
      403
    );
  }
});

test('Categories & Brands: CRUD, subcategories, circular guard, delete safeguards & duplicate checks', async () => {
  assert.ok(superAdminToken);
  const ts = Date.now();

  const catRes = await request(app)
    .post('/api/v1/admin/categories')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ name: `Kids Wear ${ts}`, displayOrder: 1 });
  assert.equal(catRes.status, 201);
  rootCatId = catRes.body.data.id;

  const subRes = await request(app)
    .post(`/api/v1/admin/categories/${rootCatId}/subcategories`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ name: `T-Shirts ${ts}`, displayOrder: 2 });
  assert.equal(subRes.status, 201);
  subCatId = subRes.body.data.id;

  // Circular parent check
  const circRes = await request(app)
    .put(`/api/v1/admin/categories/${rootCatId}`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ parentId: subCatId });
  assert.equal(circRes.status, 400);

  // Unsafe delete blocked when subcategories exist
  const unsafeDel = await request(app)
    .delete(`/api/v1/admin/categories/${rootCatId}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(unsafeDel.status, 400);

  // Stats
  const catStats = await request(app)
    .get('/api/v1/admin/categories/stats')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(catStats.status, 200);
  assert.ok(catStats.body.data.totalSubcategories >= 1);

  // Brand create & duplicate check
  const bRes = await request(app)
    .post('/api/v1/admin/brands')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ name: `Hopkid Studio ${ts}`, displayOrder: 1 });
  assert.equal(bRes.status, 201);
  brandId = bRes.body.data.id;

  const dupBrand = await request(app)
    .post('/api/v1/admin/brands')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ name: `Hopkid Studio ${ts}` });
  assert.equal(dupBrand.status, 409);
});
