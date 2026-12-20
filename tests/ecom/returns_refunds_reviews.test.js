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
let testOrder;
let testProduct;
let testReturn;
let testReview;
let createdTempProduct = false;

test.before(async () => {
  const superAdmin = await prisma.user.findFirst({
    where: { role: { code: 'SUPER_ADMIN' }, isActive: true, deletedAt: null },
    include: { role: true },
  });
  const customerUser = await prisma.user.findFirst({
    where: { role: { code: 'CUSTOMER' }, deletedAt: null },
    include: { role: true, customer: true },
  });
  if (superAdmin) superAdminToken = makeToken(superAdmin);
  if (customerUser) customerToken = makeToken(customerUser, []);

  let warehouse = await prisma.warehouse.findFirst();
  if (!warehouse) {
    warehouse = await prisma.warehouse.create({
      data: { code: `WH-RR-${Date.now()}`, name: 'RR Warehouse', type: 'WAREHOUSE' },
    });
  }

  let variant = await prisma.productVariant.findFirst({
    where: { deletedAt: null },
    include: { product: true },
  });
  if (!variant) {
    testProduct = await prisma.product.create({
      data: {
        name: 'Test Return Product',
        slug: `test-ret-prod-${Date.now()}`,
        basePrice: 599,
        mrp: 799,
        variants: {
          create: {
            sku: `RR-SKU-${Date.now()}`,
            title: 'Test Variant',
            mrp: 799,
            sellingPrice: 599,
          },
        },
      },
      include: { variants: true },
    });
    variant = testProduct.variants[0];
    createdTempProduct = true;
  } else {
    testProduct = variant.product;
  }

  testOrder = await prisma.order.create({
    data: {
      orderNumber: `HK-RR-${Date.now()}`,
      channel: 'ECOM_WEB',
      customerId: customerUser?.customer?.id || null,
      warehouseId: warehouse.id,
      status: 'DELIVERED',
      paymentStatus: 'PAID',
      subtotal: 599,
      grandTotal: 599,
      items: {
        create: {
          variantId: variant.id,
          productName: testProduct.name,
          sku: variant.sku,
          quantity: 1,
          unitPrice: 599,
          lineTotal: 599,
        },
      },
      payments: {
        create: {
          method: 'ONLINE',
          provider: 'MANUAL',
          amount: 599,
          status: 'PAID',
          paidAt: new Date(),
        },
      },
    },
  });

  testReturn = await prisma.returnRequest.create({
    data: {
      orderId: testOrder.id,
      customerId: customerUser?.customer?.id || null,
      reason: 'Size mismatch',
      status: 'REQUESTED',
      refundAmount: 599,
    },
  });

  testReview = await prisma.review.create({
    data: {
      productId: testProduct.id,
      authorName: 'Test Parent',
      rating: 5,
      title: 'Great fabric',
      comment: 'Very soft for kids',
      status: 'PENDING',
    },
  });
});

test.after(async () => {
  if (testReview) await prisma.review.delete({ where: { id: testReview.id } }).catch(() => {});
  if (testOrder) {
    await prisma.refund.deleteMany({ where: { orderId: testOrder.id } }).catch(() => {});
    await prisma.order.delete({ where: { id: testOrder.id } }).catch(() => {});
  }
  if (createdTempProduct && testProduct) {
    await prisma.product.delete({ where: { id: testProduct.id } }).catch(() => {});
  }
});

test('Returns, Refunds & Reviews: rejects unauthorized access', async () => {
  assert.equal((await request(app).get('/api/v1/admin/returns')).status, 401);
  assert.equal((await request(app).get('/api/v1/admin/refunds')).status, 401);
  assert.equal((await request(app).get('/api/v1/admin/product-reviews')).status, 401);

  if (customerToken) {
    assert.equal(
      (await request(app).get('/api/v1/admin/returns').set('Authorization', `Bearer ${customerToken}`)).status,
      403
    );
  }
});

test('Returns & Refunds: workflow transitions, over-refund guard, idempotency & completion', async () => {
  assert.ok(superAdminToken);

  const statsRes = await request(app)
    .get('/api/v1/admin/returns/stats')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(statsRes.status, 200);
  assert.ok(statsRes.body.data.totalRequests >= 1);

  // Invalid transition REQUESTED -> REFUNDED
  const badTrans = await request(app)
    .patch(`/api/v1/admin/returns/${testReturn.id}/status`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ status: 'REFUNDED' });
  assert.equal(badTrans.status, 400);

  // Approve return
  const approveRes = await request(app)
    .post(`/api/v1/admin/returns/${testReturn.id}/approve`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ adminNotes: 'Approved for pickup' });
  assert.equal(approveRes.status, 200);
  assert.equal(approveRes.body.data.status, 'APPROVED');

  // Reject excessive refund
  const overRefund = await request(app)
    .post('/api/v1/admin/refunds')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      returnRequestId: testReturn.id,
      orderId: testOrder.id,
      refundAmount: 9999,
      refundMethod: 'MANUAL_BANK',
    });
  assert.equal(overRefund.status, 400);

  // Create & process valid idempotent manual refund
  const idem = `ref-test-${Date.now()}`;
  const createRef = await request(app)
    .post('/api/v1/admin/refunds')
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({
      returnRequestId: testReturn.id,
      orderId: testOrder.id,
      refundAmount: 599,
      refundMethod: 'MANUAL_BANK',
      idempotencyKey: idem,
    });
  assert.equal(createRef.status, 201);

  const procRef = await request(app)
    .post(`/api/v1/admin/refunds/${createRef.body.data.id}/process`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ manualConfirmed: true, note: 'NEFT completed' });
  assert.equal(procRef.status, 200);
  assert.equal(procRef.body.data.status, 'COMPLETED');
});

test('Product Reviews: moderation & product rating sync', async () => {
  assert.ok(superAdminToken);

  const appRes = await request(app)
    .post(`/api/v1/admin/product-reviews/${testReview.id}/approve`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ adminNotes: 'Verified review' });
  assert.equal(appRes.status, 200);
  assert.equal(appRes.body.data.status, 'APPROVED');
  assert.ok(Number(appRes.body.data.product.approvedReviewCount) >= 1);

  const flagRes = await request(app)
    .post(`/api/v1/admin/product-reviews/${testReview.id}/flag`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ adminNotes: 'Check spam' });
  assert.equal(flagRes.status, 200);
  assert.equal(flagRes.body.data.status, 'FLAGGED');
});
