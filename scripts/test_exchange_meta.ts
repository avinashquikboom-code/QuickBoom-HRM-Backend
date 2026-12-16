import assert from 'node:assert/strict';
import { extractWebhookMeta, resolveBillAndCommissionReconciliation } from '../src/utils/commissionHelper';
const payload = { topic: 'salesexchange.created', data: {
  salesExchange: { salesExchangeId: '98c46a82-93e8-4ffc-abec-627498389452', exchangeInvoiceNo: 'HWMEX11', netAmount: 1329, branchName: 'WAREHOUSE' },
  lineItems: [
    { productID: 'p1', productNetAmount: 570, isReturnProduct: true, employeeCode: '107' },
    { productID: 'p2', productNetAmount: 1899, isReturnProduct: false, employeeCode: '107' } ] } };
const m: any = extractWebhookMeta(payload);
assert.equal(m.amount, 1329);
assert.equal(m.billId, 'HWMEX11');
assert.equal(m.invoiceNumber, 'HWMEX11');
const rec = resolveBillAndCommissionReconciliation({ eventType: 'SALES_EXCHANGE_CREATED', billId: m.billId, invoiceNumber: m.invoiceNumber, amount: m.amount, payload });
assert.equal(rec.oldBillAmount, 570, 'old bill is the returned item');
console.log('PASS exchange meta', m.billId, m.amount);
