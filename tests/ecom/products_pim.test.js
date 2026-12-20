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
let createdProductId;
let duplicatedProductId;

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

  const wh = await prisma.warehouse.findFirst();
  if (!wh) {
    await prisma.warehouse.create({
      data: { code: `WH-PIM-${Date.now()}`, name: 'PIM Warehouse', type: 'WAREHOUSE' },
    });
  }
});

test.after(async () => {
  if (duplicatedProductId) {
    await prisma.product.delete({ where: { id: duplicatedProductId } }).catch(() => {});
  }
  if (createdProductId) {
    await prisma.product.delete({ where: { id: createdProductId } }).catch(() => {});
  }
});

test('Products PIM: rejects unauthenticated and unauthorized users', async () => {
  assert.equal((await request(app).get('/api/v1/admin/products')).status, 401);
  if (customerToken) {
    assert.equal(
      (await request(app).get('/api/v1/admin/products').set('Authorization', `Bearer ${customerToken}`)).status,
      403
    );
  }
});

test('Products PIM: stats, attributes, create with variant+stock+barcode, lookup, duplicate, archive', async () => {
  assert.ok(superAdminToken);

  const sizesRes = await request(app)
    .get('/api/v1/admin/products/attributes/sizes')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(sizesRes.status, 200);
  assert.ok(sizesRes.body.data.length >= 1);

  const colorsRes = await request(app)
    .get('/api/v1/admin/products/attributes/colors')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(colorsRes.status, 200);
  assert.ok(colorsRes.body.data.length >= 1);

  const ts = Date.now();
  const sku = `HK-PIM-${ts}`;
  const bc = `BC-${ts}`;

  const createRes = await request(app)
    .post('/api/v1/admin/products')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      name: `Kids Organic Hoodie ${ts}`,
      basePrice: 799,
      mrp: 999,
      taxRate: 5,
      status: 'ACTIVE',
      variants: [
        { sku, size: 'M', color: 'Mint', sellingPrice: 799, mrp: 999, stock: 12, barcode: bc },
      ],
    });
  assert.equal(createRes.status, 201);
  createdProductId = createRes.body.data.id;

  const statsRes = await request(app)
    .get('/api/v1/admin/products/stats')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(statsRes.status, 200);
  assert.ok(statsRes.body.data.totalProducts >= 1);

  const bcRes = await request(app)
    .get(`/api/v1/admin/products/barcode/${bc}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(bcRes.status, 200);
  assert.equal(bcRes.body.data.variant.sku, sku);

  const dupRes = await request(app)
    .post(`/api/v1/admin/products/${createdProductId}/duplicate`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(dupRes.status, 201);
  duplicatedProductId = dupRes.body.data.id;
  assert.equal(dupRes.body.data.status, 'DRAFT');

  const archRes = await request(app)
    .delete(`/api/v1/admin/products/${createdProductId}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(archRes.status, 200);
  assert.equal(archRes.body.data.status, 'ARCHIVED');

  // Product Image Gallery: upload 2 images, list, set primary, reorder, delete
  const pngBuf = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );
  const up1 = await request(app)
    .post(`/api/v1/admin/products/${createdProductId}/images`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .attach('file', pngBuf, { filename: 'img1.png', contentType: 'image/png' });
  assert.equal(up1.status, 201);
  assert.equal(up1.body.data.isPrimary, true);

  const up2 = await request(app)
    .post(`/api/v1/admin/products/${createdProductId}/images`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .attach('file', pngBuf, { filename: 'img2.png', contentType: 'image/png' });
  assert.equal(up2.status, 201);

  const listImgs = await request(app)
    .get(`/api/v1/admin/products/${createdProductId}/images`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(listImgs.status, 200);
  assert.equal(listImgs.body.data.length, 2);

  const primRes = await request(app)
    .patch(`/api/v1/admin/products/${createdProductId}/images/${up2.body.data.id}/primary`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(primRes.status, 200);
  assert.equal(primRes.body.data.isPrimary, true);

  const reordRes = await request(app)
    .patch(`/api/v1/admin/products/${createdProductId}/images/reorder`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ imageIds: [up2.body.data.id, up1.body.data.id] });
  assert.equal(reordRes.status, 200);

  const delImgRes = await request(app)
    .delete(`/api/v1/admin/products/${createdProductId}/images/${up1.body.data.id}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(delImgRes.status, 200);
});
