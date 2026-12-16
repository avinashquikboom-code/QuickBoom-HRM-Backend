/** Verifies HopKid upstream-failure handling with a mocked fetch (no network, no credentials). */
import assert from 'assert';
process.env.HOPKID_REPORT_API_KEY = 'test-secret-key-123456';
import { HopKidApiClient, HopKidReportError, summarizeUpstreamBody } from '../src/services/hopkidReport/hopkidApiClient';
import { HopKidFilterService } from '../src/services/hopkidReport/hopkidFilterService';

const IIS = `<!DOCTYPE html><html><head><title> HTTP Error 500.30 - ASP.NET Core app failed to start </title><style>body{}</style></head><body><h2>HTTP Error 500.30 - ASP.NET Core app failed to start</h2></body></html>`;
const realFetch = global.fetch;
let calls = 0;
let mode: 'iis' | 'ok' = 'iis';
const UUID = '11111111-1111-1111-1111-111111111111';
(global as any).fetch = async () => {
  calls++;
  if (mode === 'iis') return new Response(IIS, { status: 500, headers: { 'content-type': 'text/html', 'x-request-id': 'req-1' } });
  return new Response(JSON.stringify({ success: true, data: [{ brandID: UUID, brandName: 'Nike' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
};

(async () => {
  const client = new HopKidApiClient('https://example.invalid/api/');
  const err: any = await client.get('Brand/GetBrandSelectList').catch(e => e);
  assert(err instanceof HopKidReportError);
  assert.strictEqual(err.upstreamStatus, 500);
  assert.strictEqual(err.statusCode, 502);
  assert.strictEqual(err.upstreamContentType, 'text/html');
  assert.strictEqual(err.upstreamCorrelationId, 'req-1');
  assert(/ASP\.NET Core app failed to start/.test(err.upstreamMessage), err.upstreamMessage);
  assert.strictEqual(err.isPayloadSizeSuspect, false, 'HTTP 500 must not trigger smaller-page retry');
  assert(!JSON.stringify(err.message).includes('test-secret-key'));
  assert(!/test-secret-key/.test(summarizeUpstreamBody('{"x-api-key":"abc12345","m":"test-secret-key-123456"}', 'application/json', ['test-secret-key-123456'])!));

  // Filter service: no cache -> real error, no fake data
  const svc = new HopKidFilterService();
  (svc as any).__proto__; // eslint
  await assert.rejects(svc.getBrands(true));

  // Warm cache, then upstream fails: stale data served, cache not destroyed
  mode = 'ok';
  const first = await svc.getBrands(true);
  assert.strictEqual(first[0].name, 'Nike');
  mode = 'iis';
  const stale = await svc.getBrands(true);
  assert.deepStrictEqual(stale, first);
  svc.clearCache();
  assert.deepStrictEqual(await svc.getBrands(), first);
  console.log('PASS hopkid upstream failure handling');
})().catch(e => { console.error('FAIL', e); process.exit(1); }).finally(() => { (global as any).fetch = realFetch; });
