const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../../src/ecom/app');
const env = require('../../src/ecom/common/config/environment');
const { prisma } = require('../../src/ecom/common/config/database');
const firebaseConfig = require('../../src/ecom/common/config/firebase');
const notificationProviders = require('../../src/ecom/modules/marketing/notifications/providers/notificationProviders');

test('Firebase: config resolves, initializes safely once, and push fails clearly when unconfigured', async () => {
  assert.equal(typeof firebaseConfig.initializeFirebase, 'function');
  assert.equal(typeof firebaseConfig.getMessaging, 'function');

  // Calling twice should return the exact same result without throwing
  const first = firebaseConfig.initializeFirebase();
  const second = firebaseConfig.initializeFirebase();
  assert.equal(first, second);

  const pushRes = await notificationProviders.sendPushMessages({
    tokens: ['dummy-token'],
    title: 'Test',
    body: 'Body',
  });
  if (!firebaseConfig.getMessaging()) {
    assert.equal(pushRes.ok, false);
    assert.match(pushRes.failureReason, /not configured/i);
  }
});

test('Session: 24h JWT expiry, absolute refresh cap, and SESSION_EXPIRED 401 enforcement', async () => {
  const loginRes = await request(app).post('/api/v1/auth/login').send({
    email: process.env.SEED_ADMIN_EMAIL || 'admin@hopkid.com',
    password: process.env.SEED_ADMIN_PASSWORD || '123456',
  });
  assert.equal(loginRes.status, 200);

  const { accessToken, refreshToken } = loginRes.body.data;
  const decoded = jwt.decode(accessToken);
  assert.ok(decoded.sid);
  assert.equal(decoded.exp - decoded.iat, 86400); // 24 hours

  const session = await prisma.userSession.findUnique({ where: { id: decoded.sid } });
  assert.ok(session);
  const diffHours = (session.expiresAt.getTime() - session.createdAt.getTime()) / (1000 * 60 * 60);
  assert.ok(diffHours > 23.9 && diffHours <= 24.1);

  // 1. Valid token accesses protected route
  const okRes = await request(app)
    .get('/api/v1/admin/ecommerce/me/permissions')
    .set('Authorization', `Bearer ${accessToken}`);
  assert.equal(okRes.status, 200);

  // 2. Refresh rotation must preserve original expiresAt (cannot extend 24h lifetime)
  const refreshRes = await request(app).post('/api/v1/auth/refresh').send({ refreshToken });
  assert.equal(refreshRes.status, 200);
  const rotatedDecoded = jwt.decode(refreshRes.body.data.accessToken);
  const rotatedSession = await prisma.userSession.findUnique({ where: { id: rotatedDecoded.sid } });
  assert.equal(rotatedSession.expiresAt.getTime(), session.expiresAt.getTime());

  // 3. Expired access token returns 401 SESSION_EXPIRED
  const expiredToken = jwt.sign(
    { sub: decoded.sub, email: decoded.email, role: decoded.role, sid: rotatedDecoded.sid },
    env.jwt.accessSecret,
    { expiresIn: -10 }
  );
  const expRes = await request(app)
    .get('/api/v1/admin/ecommerce/me/permissions')
    .set('Authorization', `Bearer ${expiredToken}`);
  assert.equal(expRes.status, 401);
  assert.equal(expRes.body.code, 'SESSION_EXPIRED');

  // 4. Force session absolute expiry -> protected route & refresh both return 401 SESSION_EXPIRED and revoke session
  await prisma.userSession.update({
    where: { id: rotatedDecoded.sid },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });

  const expiredSessRes = await request(app)
    .get('/api/v1/admin/ecommerce/me/permissions')
    .set('Authorization', `Bearer ${refreshRes.body.data.accessToken}`);
  assert.equal(expiredSessRes.status, 401);
  assert.equal(expiredSessRes.body.code, 'SESSION_EXPIRED');

  const revokedCheck = await prisma.userSession.findUnique({ where: { id: rotatedDecoded.sid } });
  assert.ok(revokedCheck.revokedAt);

  const expiredRefreshRes = await request(app)
    .post('/api/v1/auth/refresh')
    .send({ refreshToken: refreshRes.body.data.refreshToken });
  assert.equal(expiredRefreshRes.status, 401);
  assert.equal(expiredRefreshRes.body.code, 'SESSION_EXPIRED');
});
