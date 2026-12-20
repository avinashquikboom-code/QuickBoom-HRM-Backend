const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../src/ecom/app');
const { prisma } = require('../../src/ecom/common/config/database');

const ts = Date.now();
const customerA = {
  fullName: 'Rahul Sharma',
  email: `rahul.unified.${ts}@example.com`,
  phone: `98${String(ts).slice(-8)}`,
  password: 'Password123!',
};
const customerB = {
  fullName: 'Priya Verma',
  email: `priya.unified.${ts}@example.com`,
  phone: `97${String(ts).slice(-8)}`,
  password: 'Password123!',
};

let tokenA = '';
let refreshA = '';
let tokenB = '';
let customerAId = '';
let addressAId = '';
let testVariantId = '';
let testProductId = '';
let orderIdA = '';

test('Setup: ensure active product/variant and warehouse exist', async () => {
  const stockRow = await prisma.inventory.findFirst({
    where: {
      quantityOnHand: { gte: 2 },
      warehouse: { isActive: true },
      variant: { isActive: true, product: { status: 'ACTIVE', deletedAt: null } },
    },
    select: { variantId: true, variant: { select: { productId: true } } },
  });
  if (stockRow) {
    testVariantId = stockRow.variantId;
    testProductId = stockRow.variant.productId;
  } else {
    const variant = await prisma.productVariant.findFirst({
      where: { isActive: true, product: { status: 'ACTIVE', deletedAt: null } },
      select: { id: true, productId: true },
    });
    assert.ok(variant, 'Expected at least one active product variant in DB');
    testVariantId = variant.id;
    testProductId = variant.productId;
    const wh = await prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });
    assert.ok(wh, 'Expected at least one active warehouse in DB');
    await prisma.inventory.upsert({
      where: { warehouseId_variantId: { warehouseId: wh.id, variantId: testVariantId } },
      update: { quantityOnHand: { increment: 5 } },
      create: { warehouseId: wh.id, variantId: testVariantId, quantityOnHand: 5 },
    });
  }
});

test('1. Register via Flutter App -> Login via Website (email & normalized mobile)', async () => {
  const regRes = await request(app)
    .post('/api/v1/auth/register')
    .send({
      ...customerA,
      deviceName: 'Hopkid Flutter App',
    });
  assert.equal(regRes.status, 201);
  assert.ok(regRes.body.data.accessToken);
  assert.ok(regRes.body.data.customerId);
  customerAId = regRes.body.data.customerId;

  // Login from Website using email
  const webEmailLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({
      identifier: customerA.email.toUpperCase(),
      password: customerA.password,
      deviceName: 'Hopkid Web Storefront',
    });
  assert.equal(webEmailLogin.status, 200);
  assert.equal(webEmailLogin.body.data.user.customerId, customerAId);

  // Login from Website using +91 formatted mobile number
  const webPhoneLogin = await request(app)
    .post('/api/v1/auth/login')
    .send({
      identifier: `+91 ${customerA.phone}`,
      password: customerA.password,
      deviceName: 'Hopkid Web Storefront',
    });
  assert.equal(webPhoneLogin.status, 200);
  assert.equal(webPhoneLogin.body.data.user.customerId, customerAId);
  tokenA = webPhoneLogin.body.data.accessToken;
  refreshA = webPhoneLogin.body.data.refreshToken;
});

test('2. Duplicate registration prevention (same email or normalized phone)', async () => {
  const dupEmail = await request(app).post('/api/v1/auth/register').send({
    fullName: 'Duplicate Email',
    email: customerA.email.toUpperCase(),
    phone: `96${String(ts).slice(-8)}`,
    password: 'Password123!',
  });
  assert.equal(dupEmail.status, 409);

  const dupPhone = await request(app).post('/api/v1/auth/register').send({
    fullName: 'Duplicate Phone',
    email: `other.${ts}@example.com`,
    phone: `+91-${customerA.phone}`,
    password: 'Password123!',
  });
  assert.equal(dupPhone.status, 409);
});

test('3. Register via Website -> Login via Flutter App', async () => {
  const regB = await request(app).post('/api/v1/auth/register').send({
    ...customerB,
    deviceName: 'Hopkid Web Storefront',
  });
  assert.equal(regB.status, 201);

  const appLoginB = await request(app).post('/api/v1/auth/login').send({
    identifier: customerB.phone,
    password: customerB.password,
    deviceName: 'Hopkid Flutter App',
  });
  assert.equal(appLoginB.status, 200);
  tokenB = appLoginB.body.data.accessToken;
  assert.ok(tokenB);
});

test('4. Shared Profile: update via Flutter -> verify via Website', async () => {
  const patchRes = await request(app)
    .patch('/api/v1/customers/profile')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ fullName: 'Rahul K. Sharma' });
  assert.equal(patchRes.status, 200);
  assert.equal(patchRes.body.data.fullName, 'Rahul K. Sharma');

  const getRes = await request(app)
    .get('/api/v1/customers/profile')
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(getRes.status, 200);
  assert.equal(getRes.body.data.fullName, 'Rahul K. Sharma');
  assert.equal(getRes.body.data.id, customerAId);
});

test('5. Shared Addresses & ownership enforcement', async () => {
  const addRes = await request(app)
    .post('/api/v1/customers/me/addresses')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({
      label: 'Home',
      line1: 'Flat 101, Hopkid Heights',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411045',
      deliveryInstructions: 'Ring bell twice',
      isDefault: true,
    });
  assert.equal(addRes.status, 201);
  addressAId = addRes.body.data.id;

  const listRes = await request(app)
    .get('/api/v1/customers/me/addresses')
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(listRes.status, 200);
  assert.ok(listRes.body.data.some((a) => a.id === addressAId && a.deliveryInstructions === 'Ring bell twice'));

  // Customer B cannot modify or delete Customer A address
  const unauthPatch = await request(app)
    .patch(`/api/v1/customers/me/addresses/${addressAId}`)
    .set('Authorization', `Bearer ${tokenB}`)
    .send({ city: 'Delhi' });
  assert.equal(unauthPatch.status, 404);
});

test('6. Shared Cart & Guest Cart Merge', async () => {
  const mergeRes = await request(app)
    .post('/api/v1/cart/merge')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ items: [{ variantId: testVariantId, quantity: 2 }] });
  assert.equal(mergeRes.status, 200);
  assert.ok(mergeRes.body.data.items.some((i) => i.variantId === testVariantId && i.quantity >= 2));

  const getCartRes = await request(app)
    .get('/api/v1/cart')
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(getCartRes.status, 200);
  assert.ok(getCartRes.body.data.items.length >= 1);
});

test('7. Shared Wishlist & Merge', async () => {
  const mergeWish = await request(app)
    .post('/api/v1/wishlist/merge')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({ productIds: [testProductId] });
  assert.equal(mergeWish.status, 200);
  assert.ok(mergeWish.body.data.some((w) => w.productId === testProductId));
});

test('8. Shared Orders & Cross-Customer Isolation', async () => {
  const orderRes = await request(app)
    .post('/api/v1/orders')
    .set('Authorization', `Bearer ${tokenA}`)
    .send({
      channel: 'ECOM_APP',
      idempotencyKey: `unified-order-${ts}`,
      items: [{ variantId: testVariantId, quantity: 1 }],
      shippingAddress: { line1: 'Flat 101, Hopkid Heights', city: 'Pune', state: 'Maharashtra', postalCode: '411045' },
      paymentMethod: 'ONLINE',
    });
  assert.equal(orderRes.status, 201);
  orderIdA = orderRes.body.data.id;

  const listOrdersA = await request(app)
    .get('/api/v1/orders')
    .set('Authorization', `Bearer ${tokenA}`);
  assert.equal(listOrdersA.status, 200);
  assert.ok(listOrdersA.body.data.some((o) => o.id === orderIdA));

  // Customer B cannot access Customer A order
  const unauthOrder = await request(app)
    .get(`/api/v1/orders/${orderIdA}`)
    .set('Authorization', `Bearer ${tokenB}`);
  assert.equal(unauthOrder.status, 403);
});

test('9. Logout revokes session & blocks protected routes', async () => {
  const logoutRes = await request(app)
    .post('/api/v1/auth/logout')
    .send({ refreshToken: refreshA });
  assert.equal(logoutRes.status, 200);

  const refreshAfterLogout = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: refreshA });
  assert.equal(refreshAfterLogout.status, 401);

  const unauthProfile = await request(app).get('/api/v1/customers/profile');
  assert.equal(unauthProfile.status, 401);
});

test.after(async () => {
  if (orderIdA) {
    await prisma.invoice.deleteMany({ where: { orderId: orderIdA } }).catch(() => {});
    await prisma.orderItem.deleteMany({ where: { orderId: orderIdA } }).catch(() => {});
    await prisma.order.deleteMany({ where: { id: orderIdA } }).catch(() => {});
  }
  await prisma.customer.deleteMany({ where: { email: { in: [customerA.email, customerB.email] } } }).catch(() => {});
  await prisma.user.deleteMany({ where: { email: { in: [customerA.email, customerB.email] } } }).catch(() => {});
  await prisma.$disconnect();
});
