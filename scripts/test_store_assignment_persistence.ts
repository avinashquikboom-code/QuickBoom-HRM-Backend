/**
 * Employee store assignment persistence test.
 * Creates fixtures, so it only runs against a disposable database whose name ends in "_storetest":
 *   createdb hrm_storetest
 *   DATABASE_URL=.../hrm_storetest npx prisma db push
 *   DATABASE_URL=.../hrm_storetest npx ts-node --transpile-only scripts/test_store_assignment_persistence.ts
 * Set SYNC_MODULE=../dist/utils/employeeSync to run only the background sync check against another build.
 */
if (!/_storetest(\?|$)/.test(process.env.DATABASE_URL || '')) {
  console.error('Refusing to run: DATABASE_URL must point to a disposable *_storetest database.');
  process.exit(1);
}
process.env.HOPKID_API_URL = 'https://hopkid.invalid/api/Employee/GetEmployeeList';
process.env.HOPKID_API_KEY = 'test-key';

import assert from 'assert';
import express from 'express';
import http from 'http';

// No real provider calls: HopKid is faked and every other external host is refused.
let providerRows: any[] = [];
const realFetch = global.fetch;
global.fetch = (async (input: any, init?: any) => {
  const url = String(input);
  if (url.startsWith('http://127.0.0.1')) return realFetch(input, init);
  if (url.includes('/Employee/GetEmployeeList')) return new Response(JSON.stringify({ data: providerRows }), { status: 200 });
  throw new Error('External request blocked in test');
}) as typeof fetch;

// Lets consecutive syncs pass the 10 second cooldown.
let clockOffset = 0;
const realNow = Date.now;
Date.now = () => realNow() + clockOffset;

async function main() {
  const { prisma } = await import('../src/utils/db');
  const { signToken } = await import('../src/utils/jwt');
  const sync = await import(process.env.SYNC_MODULE || '../src/utils/employeeSync');
  const webhook = await import('../src/controllers/employeeWebhookController');
  const adminRoutes = (await import('../src/routes/adminRoutes')).default;
  const hrRoutes = (await import('../src/routes/hr/hrRoutes')).default;

  const stamp = realNow();
  await prisma.workMode.upsert({ where: { id: 'OFFICE' }, update: {}, create: { id: 'OFFICE', name: 'Office' } });
  const mkStore = (n: string) => prisma.store.create({ data: { name: `${n} ${stamp}`, code: `${n}${stamp}` } });
  const storeA = await mkStore('A');
  const storeB = await mkStore('B');
  const admin = await prisma.user.create({ data: { email: `admin${stamp}@example.test`, password: 'x', role: 'ADMIN' } });
  const emp = await prisma.employee.create({
    data: { employeeCode: `T${stamp}`, firstName: 'Test', lastName: 'Person', source: 'HOPKID' },
  });

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/hr', hrRoutes);
  const server = http.createServer(app);
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as any).port}/api`;

  const call = async (method: string, path: string, body?: unknown) => {
    const token = signToken({ id: admin.id, email: admin.email!, role: 'ADMIN' } as any);
    const res = await realFetch(base + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as any };
  };
  const row = () => prisma.employee.findUniqueOrThrow({ where: { id: emp.id } });
  const expectStore = async (id: number | null, label: string) => {
    assert.strictEqual((await row()).storeId, id, label);
    console.log(`  PASS ${label}`);
  };
  const runSync = async (branchName?: string) => {
    providerRows = [{ employeeCode: emp.employeeCode, employeeName: 'Test Person', isActive: true, ...(branchName && { branchName }) }];
    clockOffset += 11_000;
    await sync.syncHopkidEmployees();
  };

  try {
    if (process.env.SYNC_MODULE) {
      await prisma.employee.update({ where: { id: emp.id }, data: { storeId: storeA.id } });
      await runSync('Branch With No Matching Store');
      await expectStore(storeA.id, 'sync with an unmatched branch name keeps the store');
      return;
    }

    let r = await call('PUT', `/admin/employees/${emp.id}`, { storeId: storeA.id });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    await expectStore(storeA.id, '1. assign a store');

    for (let i = 0; i < 3; i++) {
      r = await call('GET', `/admin/employees?search=${emp.employeeCode}`);
      assert.strictEqual(r.body.employees[0].store.id, String(storeA.id));
    }
    await expectStore(storeA.id, '2-4. reload, navigate back and new session return the saved store');

    r = await call('PUT', `/admin/employees/${emp.id}`, { firstName: 'Renamed', phone: '9000000001' });
    assert.strictEqual(r.status, 200);
    await expectStore(storeA.id, '5. admin name/phone update without storeId');
    r = await call('PUT', `/hr/employees/${emp.id}`, { firstName: 'Renamed', lastName: 'Again', status: 'active' });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    await expectStore(storeA.id, '5. HR update without storeId');
    assert.ok((await row()).officeId, 'HR update without officeId keeps the office');

    for (const branch of [undefined, 'Branch With No Matching Store', storeB.name]) {
      await webhook.processEmployeeUpdated({ data: { employeeCode: emp.employeeCode, employeeName: 'Test Person', ...(branch && { branchName: branch }) } });
      await expectStore(storeA.id, `6. webhook update (branch: ${branch ? (branch === storeB.name ? 'another store' : 'unmatched') : 'absent'})`);
      await runSync(branch);
      await expectStore(storeA.id, `7. background sync (branch: ${branch ? (branch === storeB.name ? 'another store' : 'unmatched') : 'absent'})`);
    }
    await sync.syncStoresAndOffices();
    await expectStore(storeA.id, '8. store/office mirror job');

    r = await call('PUT', `/admin/offices/assign-employee/${emp.id}`, {});
    assert.strictEqual(r.status, 400);
    await expectStore(storeA.id, 'empty assign request is rejected, not treated as unassign');
    r = await call('PUT', `/admin/employees/${emp.id}`, { storeId: 'abc' });
    assert.strictEqual(r.status, 400);
    await expectStore(storeA.id, 'invalid storeId is rejected');
    r = await call('PUT', `/admin/employees/${emp.id}`, { storeId: 999999 });
    assert.strictEqual(r.status, 400);
    await expectStore(storeA.id, 'unknown store returns an error');

    r = await call('PUT', `/admin/employees/${emp.id}`, { storeId: storeB.id });
    assert.strictEqual(Number(r.body.employee.store.id), storeB.id, 'response returns the persisted store');
    await expectStore(storeB.id, '9. change the assigned store');

    // Location page / Access Control assign by office only.
    const user = await prisma.user.create({ data: { email: `emp${stamp}@example.test`, password: 'x' } });
    await prisma.employee.update({ where: { id: emp.id }, data: { userId: user.id } });
    const officeA = await prisma.office.findFirstOrThrow({ where: { code: storeA.code! } });
    r = await call('POST', '/admin/employees/assign', { userId: user.id, officeId: String(officeA.id) });
    assert.strictEqual(r.status, 200, JSON.stringify(r.body));
    await expectStore(storeA.id, 'assign by office from the Location page also saves the store');
    await sync.syncStoresAndOffices();
    assert.strictEqual((await row()).officeId, officeA.id, 'the mirror job does not move the office back');
    r = await call('POST', '/admin/employees/assign', { userId: user.id });
    await expectStore(storeA.id, 'assign request without officeId keeps the store');
    assert.strictEqual((await row()).officeId, officeA.id);

    await prisma.store.update({ where: { id: storeA.id }, data: { isActive: false } });
    r = await call('PUT', `/admin/employees/${emp.id}`, { storeId: storeA.id, firstName: 'Still' });
    assert.strictEqual(r.status, 200);
    await expectStore(storeA.id, 'other fields stay editable when the current store is deactivated');

    r = await call('PUT', `/admin/offices/assign-employee/${emp.id}`, { officeId: null });
    assert.strictEqual(r.status, 200);
    await expectStore(null, '10. explicit unassign');
    await runSync(storeB.name);
    await expectStore(null, '10. sync does not undo an explicit unassign');

    const logs = await prisma.activityLog.findMany({
      where: { action: 'EMPLOYEE_STORE_CHANGED', entityId: String(emp.id) },
      orderBy: { createdAt: 'asc' },
    });
    const trail = logs.map((l) => JSON.parse(l.metadata!)).map((m) => [m.previousStoreId, m.newStoreId]);
    assert.deepStrictEqual(trail, [[null, storeA.id], [storeA.id, storeB.id], [storeB.id, storeA.id], [storeA.id, null]]);
    assert.ok(logs.every((l) => l.actorId === String(admin.id)));
    console.log('  PASS audit log records every change once, with previous store, new store and actor');
  } finally {
    server.close();
    await prisma.$disconnect();
  }
}

main().then(
  () => { console.log('ALL PASSED'); process.exit(0); },
  (error) => { console.error('FAILED:', error); process.exit(1); },
);
