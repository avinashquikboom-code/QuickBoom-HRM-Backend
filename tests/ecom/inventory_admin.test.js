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

test('Inventory Admin: rejects unauthenticated requests with 401', async () => {
  const res = await request(app).get('/api/v1/admin/inventory');
  assert.equal(res.status, 401);
});

test('Inventory Admin: stats, adjustments, transfers, receipts, barcode lookup, movements & CSV export', async () => {
  const token = await getAdminToken();
  const suffix = Date.now();

  // Create two test warehouses
  const wh1Res = await request(app)
    .post('/api/v1/admin/inventory/warehouses')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: `WH-SRC-${suffix}`, name: `Source WH ${suffix}`, type: 'WAREHOUSE' });
  assert.equal(wh1Res.status, 201);
  const wh1Id = wh1Res.body.data.id;

  const wh2Res = await request(app)
    .post('/api/v1/admin/inventory/warehouses')
    .set('Authorization', `Bearer ${token}`)
    .send({ code: `WH-DST-${suffix}`, name: `Dest WH ${suffix}`, type: 'STORE' });
  assert.equal(wh2Res.status, 201);
  const wh2Id = wh2Res.body.data.id;

  // Create test product + variant + barcode
  const prodRes = await request(app)
    .post('/api/v1/admin/products')
    .set('Authorization', `Bearer ${token}`)
    .send({
      name: `Inventory Tee ${suffix}`,
      basePrice: 499,
      mrp: 699,
      status: 'ACTIVE',
      variants: [
        {
          sku: `INV-SKU-${suffix}`,
          title: 'Red / 4Y',
          size: '4Y',
          color: 'Red',
          mrp: 699,
          sellingPrice: 499,
          barcode: `BC-${suffix}`,
          initialStock: 10,
        },
      ],
    });
  assert.equal(prodRes.status, 201);
  const variantId = prodRes.body.data.variants[0].id;
  const productId = prodRes.body.data.id;

  try {
    // 1. Receive Stock (12 received, 2 damaged => 10 accepted)
    const rcptRes = await request(app)
      .post('/api/v1/admin/inventory/receipts')
      .set('Authorization', `Bearer ${token}`)
      .send({
        warehouseId: wh1Id,
        purchaseReference: `PO-${suffix}`,
        supplierReference: `SUP-${suffix}`,
        items: [{ variantId, receivedQuantity: 12, damagedQuantity: 2, acceptedQuantity: 10 }],
      });
    assert.equal(rcptRes.status, 201);

    // 2. Stock Adjustment (+5)
    const adjRes = await request(app)
      .post('/api/v1/admin/inventory/adjustments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        warehouseId: wh1Id,
        variantId,
        adjustmentType: 'STOCK_INCREASE',
        quantity: 5,
        reason: 'Found extra box',
        referenceNumber: `ADJ-${suffix}`,
      });
    assert.equal(adjRes.status, 201);
    assert.equal(adjRes.body.data.inventory.quantityOnHand, 15);
    assert.equal(adjRes.body.data.movement.previousQuantity, 10);

    // Reject negative adjustment
    const negRes = await request(app)
      .post('/api/v1/admin/inventory/adjustments')
      .set('Authorization', `Bearer ${token}`)
      .send({
        warehouseId: wh1Id,
        variantId,
        adjustmentType: 'STOCK_DECREASE',
        quantity: 999,
        reason: 'Test over-deduct',
      });
    assert.equal(negRes.status, 400);

    // 3. Barcode Lookup
    const bcRes = await request(app)
      .get(`/api/v1/admin/inventory/barcode/BC-${suffix}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(bcRes.status, 200);
    assert.equal(bcRes.body.data.variant.id, variantId);

    // 4. Stock Transfer (Draft -> Submit -> Receive -> Duplicate Receive Blocked)
    const trfRes = await request(app)
      .post('/api/v1/admin/inventory/transfers')
      .set('Authorization', `Bearer ${token}`)
      .send({
        sourceWarehouseId: wh1Id,
        destinationWarehouseId: wh2Id,
        reference: `TRF-${suffix}`,
        submitImmediately: false,
        items: [{ variantId, quantity: 4 }],
      });
    assert.equal(trfRes.status, 201);
    assert.equal(trfRes.body.data.status, 'DRAFT');
    const trfId = trfRes.body.data.id;

    const subRes = await request(app)
      .patch(`/api/v1/admin/inventory/transfers/${trfId}/submit`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(subRes.status, 200);
    assert.equal(subRes.body.data.status, 'IN_TRANSIT');

    const recRes = await request(app)
      .patch(`/api/v1/admin/inventory/transfers/${trfId}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    assert.equal(recRes.status, 200);
    assert.equal(recRes.body.data.status, 'RECEIVED');

    const dupRec = await request(app)
      .patch(`/api/v1/admin/inventory/transfers/${trfId}/receive`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    assert.equal(dupRec.status, 400);

    // 5. Stats, Movements, and CSV Export
    const statsRes = await request(app)
      .get('/api/v1/admin/inventory/stats')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(statsRes.status, 200);
    assert.ok(statsRes.body.data.totalWarehouses >= 2);

    const movRes = await request(app)
      .get(`/api/v1/admin/inventory/movements?variantId=${variantId}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(movRes.status, 200);
    assert.ok(movRes.body.data.length >= 4);

    const csvRes = await request(app)
      .get('/api/v1/admin/inventory/export')
      .set('Authorization', `Bearer ${token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.text, /Inventory ID,Product Name/);
  } finally {
    await prisma.stockTransfer.deleteMany({ where: { sourceWarehouseId: wh1Id } }).catch(() => {});
    await prisma.stockReceipt.deleteMany({ where: { warehouseId: wh1Id } }).catch(() => {});
    await prisma.stockMovement.deleteMany({ where: { variantId } }).catch(() => {});
    await prisma.inventory.deleteMany({ where: { variantId } }).catch(() => {});
    await prisma.barcode.deleteMany({ where: { variantId } }).catch(() => {});
    await prisma.productVariant.deleteMany({ where: { productId } }).catch(() => {});
    await prisma.product.deleteMany({ where: { id: productId } }).catch(() => {});
    await prisma.warehouse.deleteMany({ where: { id: { in: [wh1Id, wh2Id] } } }).catch(() => {});
  }
});
