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
  // Validation failure (no product ID on line 'b'): the sent commission is still used, not 0.
  const noId = (id: string, amt: number, sent: number) => ({ saleItemId: id, variantId: 'blue', quantity: 1, netAmountExTax: amt, commissionAmount: sent });
  const r = await calc(percent(), [noId('a', 1000, 10), noId('b', 500, 5.7)]);
  assert.equal(r.hasMissingInvoiceData, false);
  assert.equal(r.productCommissionBreakdown[1].commissionAmount, 5.7);
  assert.equal(r.commissionAmount, 15.7);
  // With no sent amount, the line is still flagged, not silently 0.
  const r2 = await calc(percent(), [{ saleItemId: 'c', variantId: 'blue', quantity: 1, netAmountExTax: 500 }]);
  assert.equal(r2.commissionAmount, null);
  console.log('PASS validation-failure keeps sent commission');
}
main().catch((err) => { console.error('FAIL', err); process.exit(1); });
