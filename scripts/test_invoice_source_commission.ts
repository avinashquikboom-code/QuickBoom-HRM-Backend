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
  const sent = (id: string, variant: string, amountEx: number, pct: number, amt: unknown) => ({ ...line(id, 1, amountEx), variantId: variant, commission: pct, commissionAmount: amt });
  // Sent amount wins even where HRM has a rule (mapped 'blue' would be 2.75% = 27.5).
  let r = await calc(percent(), [sent('a','blue',1000,1,10)]);
  assert.equal(r.commissionAmount, 10);
  assert.equal(r.productCommissionBreakdown[0].commissionSource, 'SOURCE_PAYLOAD');
  // Unmapped product uses the sent amount; 0 is honoured.
  r = await calc(percent(), [sent('a','red',1149,1,11.49), sent('b','red',795,0,0)]);
  assert.equal(r.commissionAmount, 11.49);
  assert.equal(r.hasMissingConfiguration, false);
  // No sent amount: falls back to HRM rules (mapped) or needs configuration (unmapped).
  r = await calc(percent(), [line('a',1,1000)]);
  assert.equal(r.commissionAmount, 27.5);
  r = await calc(percent(), [{ ...line('c',1,500), variantId:'red' }]);
  assert.equal(r.commissionAmount, null);
  assert.equal(r.hasMissingConfiguration, true);
  console.log('PASS source commission used');
}
main().catch((err) => { console.error('FAIL', err); process.exit(1); });
