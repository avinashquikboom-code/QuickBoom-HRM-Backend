import assert from 'node:assert/strict';
import { Prisma } from '@prisma/client';
import { calculateInvoiceCommission } from '../src/services/invoiceCommissionService';

// (fallback test) A line with a missing, zero or invalid quantity must not blank the whole invoice.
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
  // 'red' has no HRM mapping. The source commission is used for it; mapped line uses the HRM rate.
  const unmapped = (id: string, amount: number, sent: unknown) => ({ ...line(id, 1, amount), variantId: 'red', commission: 1, commissionAmount: sent });
  let r = await calc(percent(), [line('a', 1, 1000), unmapped('b', 1149, 11.49)]);
  assert.equal(r.commissionAmount, 38.99, '27.5 HRM + 11.49 source');
  assert.equal(r.hasMissingConfiguration, false);
  assert.equal(r.productCommissionBreakdown[1].commissionSource, 'SOURCE_PAYLOAD');
  // Source commission of 0 is honoured.
  r = await calc(percent(), [unmapped('b', 795, 0)]);
  assert.equal(r.commissionAmount, 0);
  assert.equal(r.commissionState, 'COMPLETE');
  // No source commission: still needs configuration.
  r = await calc(percent(), [{ ...line('c', 1, 500), variantId: 'red' }]);
  assert.equal(r.commissionAmount, null);
  assert.equal(r.hasMissingConfiguration, true);
  console.log('PASS source commission fallback');
}

main().catch((err) => { console.error('FAIL', err); process.exit(1); });
