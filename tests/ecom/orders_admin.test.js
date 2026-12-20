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
let testWarehouse;
let testVariant;
let createdTempVariant = false;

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

  testWarehouse = await prisma.warehouse.findFirst();
  if (!testWarehouse) {
    testWarehouse = await prisma.warehouse.create({
      data: { code: `WH-TST-${Date.now()}`, name: 'Test Warehouse', type: 'WAREHOUSE' },
    });
  }

  testVariant = await prisma.productVariant.findFirst({ where: { deletedAt: null } });
  if (!testVariant) {
    const prod = await prisma.product.create({
      data: {
        name: 'Test Kids Tee',
        slug: `test-kids-tee-${Date.now()}`,
        basePrice: 499,
        mrp: 699,
        variants: {
          create: {
            sku: `TST-SKU-${Date.now()}`,
            title: 'Test Tee - 4-5Y',
            size: '4-5Y',
            color: 'Teal',
            mrp: 699,
            sellingPrice: 499,
          },
        },
      },
      include: { variants: true },
    });
    testVariant = prod.variants[0];
    createdTempVariant = true;
  }

  testOrder = await prisma.order.create({
    data: {
      orderNumber: `HK-ORD-TST-${Date.now()}`,
      channel: 'ECOM_WEB',
      customerId: customerUser?.customer?.id || null,
      warehouseId: testWarehouse.id,
      status: 'PENDING',
      paymentStatus: 'PAID',
      subtotal: 499,
      discountTotal: 50,
      taxTotal: 25,
      shippingTotal: 0,
      grandTotal: 474,
      items: {
        create: {
          variantId: testVariant.id,
          productName: 'Test Kids Tee',
          sku: testVariant.sku,
          quantity: 1,
          unitPrice: 499,
          discount: 50,
          taxAmount: 25,
          lineTotal: 474,
        },
      },
      payments: {
        create: {
          method: 'ONLINE',
          provider: 'RAZORPAY',
          transactionRef: `pay_test_${Date.now()}`,
          amount: 474,
          status: 'PAID',
          paidAt: new Date(),
        },
      },
    },
  });
});

test.after(async () => {
  if (testOrder) {
    await prisma.order.delete({ where: { id: testOrder.id } }).catch(() => {});
  }
  if (createdTempVariant && testVariant) {
    await prisma.product.deleteMany({ where: { id: testVariant.productId } }).catch(() => {});
  }
});

test('Orders Admin: rejects unauthenticated and unauthorized requests', async () => {
  const unauth = await request(app).get('/api/v1/admin/ecommerce/orders');
  assert.equal(unauth.status, 401);

  if (customerToken) {
    const forbidden = await request(app)
      .get('/api/v1/admin/ecommerce/orders')
      .set('Authorization', `Bearer ${customerToken}`);
    assert.equal(forbidden.status, 403);
  }
});

test('Orders Admin: list, search, filter, stats, details, invoice, status validation & export', async () => {
  assert.ok(superAdminToken);

  const listRes = await request(app)
    .get(`/api/v1/admin/ecommerce/orders?search=${encodeURIComponent(testOrder.orderNumber)}&channel=ECOM_WEB&paymentStatus=PAID`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.some((o) => o.id === testOrder.id));
  const row = listRes.body.data.find((o) => o.id === testOrder.id);
  assert.equal(row.amountPaid, 474);
  assert.equal(row.outstandingAmount, 0);

  const statsRes = await request(app)
    .get('/api/v1/admin/ecommerce/orders/stats')
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(statsRes.status, 200);
  assert.ok(statsRes.body.data.totalOrders >= 1);

  const detailRes = await request(app)
    .get(`/api/v1/admin/ecommerce/orders/${testOrder.id}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(detailRes.status, 200);
  assert.equal(detailRes.body.data.items.length, 1);

  const invRes = await request(app)
    .get(`/api/v1/admin/ecommerce/orders/${testOrder.id}/invoice`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(invRes.status, 200);
  assert.ok(invRes.body.data.invoice.invoiceNumber.startsWith('HK-INV-'));

  // Invalid transition PENDING -> DELIVERED
  const invalidTrans = await request(app)
    .patch(`/api/v1/admin/ecommerce/orders/${testOrder.id}/status`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ status: 'DELIVERED' });
  assert.equal(invalidTrans.status, 400);

  // Cancellation requires reason
  const missingReason = await request(app)
    .patch(`/api/v1/admin/ecommerce/orders/${testOrder.id}/status`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ status: 'CANCELLED' });
  assert.equal(missingReason.status, 400);

  // Valid transition PENDING -> CONFIRMED
  const validTrans = await request(app)
    .patch(`/api/v1/admin/ecommerce/orders/${testOrder.id}/status`)
    .set('Authorization', `Bearer ${superAdminToken}`)
    .send({ status: 'CONFIRMED', note: 'Verified by admin' });
  assert.equal(validTrans.status, 200);
  assert.equal(validTrans.body.data.status, 'CONFIRMED');

  const csvRes = await request(app)
    .get(`/api/v1/admin/ecommerce/orders/export?ids=${testOrder.id}`)
    .set('Authorization', `Bearer ${superAdminToken}`);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.headers['content-type'], /text\/csv/);
  assert.match(csvRes.text, new RegExp(testOrder.orderNumber));
});
