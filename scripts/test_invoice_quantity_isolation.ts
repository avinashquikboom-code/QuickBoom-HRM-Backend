import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { calculateInvoiceCommission } from '../src/services/invoiceCommissionService';

// A line with a missing, zero or invalid quantity must not blank the whole invoice.
// Quantity only prices per-unit fixed rates, so the other lines keep their commission.

const at = new Date('2026-10-01T00:00:00Z');
const productId = '11111111-1111-4111-8111-111111111111';
const sub = { id: 'sub', externalId: 'shirts', name: 'Shirts' };

type Policy = { type: string; rate: Prisma.Decimal; fixedBasis: string };

function makeTx(policy: Policy): any {
  return {
    hrmCommissionSubcategory: { findUnique: async ({ where }: any) => (where.id === sub.id ? sub : null) },
    hrmCommissionMapping: {
      findFirst: async ({ where }: any) =>
        where.productId === productId && where.variantId === 'blue' ? { subcategoryId: sub.id } : null,
    },
    pOSProduct: { findMany: async () => [{ id: productId, name: 'Shirt', category: null }] },
    hrmCommissionRate: { findMany: async () => [{ id: 'rate', basis: 'NET_EX_TAX', isActive: true, ...policy }] },
    hrmCommissionDocument: { findMany: async () => [] },
    hrmCommissionSettings: { findUnique: async () => null },
  };
}

const line = (saleItemId: string, quantity: unknown, netAmountExTax: number) => ({
  product_id: '123',
  variantId: 'blue',
  saleItemId,
  quantity,
  netAmountExTax,
});

const invoice = (lineItems: any[]) => ({
  eventType: 'INVOICE_CREATED',
  data: { invoice: { invoiceId: '31119', invoiceDate: at.toISOString(), storeId: 1, lineItems } },
});

const calc = (policy: Policy, lineItems: any[]) =>
  calculateInvoiceCommission(makeTx(policy), null, invoice(lineItems), { storeId: 1, at, reference: '31119' });

const percent = (): Policy => ({ type: 'PERCENTAGE', rate: new Prisma.Decimal('2.75'), fixedBasis: 'UNIT' });

async function main() {
  // Valid lines: 2.75% of 1000 and of 500.
  let r = await calc(percent(), [line('a', 1, 1000), line('b', 1, 500)]);
  assert.equal(r.commissionAmount, 41.25);
  assert.equal(r.hasMissingInvoiceData, false);

  // Percentage commission depends on revenue, not quantity: a bad quantity on one line
  // must not stop the invoice from being commissioned.
  for (const bad of [0, null, '', undefined, -1, 'abc']) {
    r = await calc(percent(), [line('a', 1, 1000), line('b', bad, 500)]);
    assert.equal(r.commissionAmount, 41.25, `percentage invoice with quantity ${JSON.stringify(bad)}`);
    assert.equal(r.hasMissingInvoiceData, false, `percentage invoice with quantity ${JSON.stringify(bad)}`);
  }

  // Per-unit fixed rate: 2.75 per unit. The line with a bad quantity cannot be priced; the
  // other line keeps its amount and the invoice total stays unavailable.
  const perUnit: Policy = { type: 'FIXED', rate: new Prisma.Decimal('2.75'), fixedBasis: 'UNIT' };
  r = await calc(perUnit, [line('a', 2, 1000), line('b', 0, 500)]);
  assert.equal(r.commissionAmount, null);
  assert.equal(r.hasMissingInvoiceData, true);
  const [a, b] = r.productCommissionBreakdown;
  assert.equal(a.commissionAmount, 5.5, '2 units at 2.75');
  assert.equal(a.commissionState, 'CONFIGURED');
  assert.equal(b.missingReason, 'QUANTITY_INVALID');
  assert.equal(b.commissionState, 'INVOICE_DATA_MISSING');

  // Per-line fixed rate: quantity is not needed, so both lines are priced.
  const perLine: Policy = { type: 'FIXED', rate: new Prisma.Decimal('2.75'), fixedBasis: 'LINE' };
  r = await calc(perLine, [line('a', 1, 1000), line('b', 0, 500)]);
  assert.equal(r.commissionAmount, 5.5);
  assert.equal(r.hasMissingInvoiceData, false);

  console.log('PASS invoice quantity isolation: percentage and per-line lines priced, per-unit line flagged');
}

main().catch((err) => {
  console.error('FAIL', err);
  process.exit(1);
});
