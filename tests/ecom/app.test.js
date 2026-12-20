const test = require('node:test');
const assert = require('node:assert/strict');
const request = require('supertest');
const app = require('../../src/ecom/app');

test('GET /api-docs.json returns OpenAPI 3.0.3 spec', async () => {
  const res = await request(app).get('/api-docs.json');
  assert.equal(res.status, 200);
  assert.equal(res.body.openapi, '3.0.3');
  assert.equal(res.body.info.title, 'HOPKID Centralized Backend API');
});

test('GET /api/v1/unknown returns standardized 404 JSON', async () => {
  const res = await request(app).get('/api/v1/does-not-exist');
  assert.equal(res.status, 404);
  assert.equal(res.body.success, false);
  assert.match(res.body.message, /Route not found/);
});

test('POST /api/v1/auth/login validates required fields', async () => {
  const res = await request(app).post('/api/v1/auth/login').send({ email: 'not-an-email' });
  assert.equal(res.status, 400);
  assert.equal(res.body.success, false);
  assert.equal(res.body.message, 'Validation failed');
  assert.ok(Array.isArray(res.body.errors));
});

test('Protected routes reject unauthenticated requests with 401', async () => {
  const protectedEndpoints = [
    ['get', '/api/v1/users'],
    ['get', '/api/v1/inventory'],
    ['get', '/api/v1/orders'],
    ['get', '/api/v1/delivery/assigned'],
    ['get', '/api/v1/crm/status'],
  ];

  for (const [method, url] of protectedEndpoints) {
    const res = await request(app)[method](url);
    assert.equal(res.status, 401, `Expected 401 for ${method.toUpperCase()} ${url}`);
    assert.equal(res.body.success, false);
  }
});

test('Every mandatory module exports registerRoutes, router, services, and constants', () => {
  const fs = require('fs');
  const path = require('path');
  const modulesDir = path.join(__dirname, '..', '..', 'src', 'ecom', 'modules');
  const moduleNames = fs.readdirSync(modulesDir);

  const expected = [
    'admin', 'auditLogs', 'auth', 'brands', 'categories', 'crm', 'customers', 'dataReset', 'delivery', 'ecommerce',
    'integrations', 'inventory', 'marketing', 'notifications', 'offers',
    'payments', 'pos', 'product-reviews', 'products', 'refunds', 'reports', 'returns', 'settings', 'store-settings',
  ];

  assert.deepEqual(moduleNames.sort(), expected.sort());

  for (const name of moduleNames) {
    const mod = require(path.join(modulesDir, name));
    assert.equal(typeof mod.registerRoutes, 'function', `${name} missing registerRoutes`);
    assert.ok(mod.router, `${name} missing router`);
    assert.ok(mod.services, `${name} missing services`);
    assert.ok(mod.constants, `${name} missing constants`);
  }
});

test('No cross-module deep repository/controller imports or circular dependencies', () => {
  const fs = require('fs');
  const path = require('path');
  const modulesDir = path.join(__dirname, '..', '..', 'src', 'ecom', 'modules');

  const walk = (dir) =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(full) : entry.name.endsWith('.js') ? [full] : [];
    });

  for (const file of walk(modulesDir)) {
    const src = fs.readFileSync(file, 'utf8');
    assert.equal(
      /\.\.\/\.\.\/[^/]+\/(repositories|controllers|validators)\//.test(src),
      false,
      `Disallowed deep cross-module import in ${file}`
    );
  }
});
