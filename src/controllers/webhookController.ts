import { invoiceTimestampField, resolveInvoiceSaleTime } from '../services/invoiceSaleTime';
import { calculateInvoiceCommission, resolveInvoiceStore } from '../services/invoiceCommissionService';
import { extractProductLineMeta } from '../utils/productLineMeta';
import { Request, Response } from 'express';
import { prisma } from '../utils/db';
import { CommissionService } from '../services/commissionService';
import {
  extractWebhookMeta,
  resolveEmployeeId,
  safeParseAmount,
  safeParseDate,
  parseSaleDateCorrectly,
  fetchHopkidInvoiceDetails,
  updateEmployeeWalletCommission,
  broadcastCommissionEvent,
  parseIsOld,
  normalizeEventType,
  getNumericInvoiceNumber,
  calculateEffectiveCommissionForLineItem,
} from '../utils/commissionHelper';
import { checkWebhookIdempotency } from '../utils/webhookIdempotency';
import { getWebSocketInstance } from '../utils/websocketSingleton';
import {
  processEmployeeCreated as execEmployeeCreated,
  processEmployeeUpdated as execEmployeeUpdated,
  processEmployeeDeleted as execEmployeeDeleted,
} from './employeeWebhookController';

console.log('[Webhook Controller] ✅ Centralized Webhook Controller Loaded');

function describeWebhookShape(value: unknown, depth = 0): unknown {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    const firstObject = value.find(item => item !== null && typeof item === 'object');
    return {
      type: 'array',
      length: value.length,
      itemKeys: firstObject ? Object.keys(firstObject).slice(0, 80) : [],
    };
  }
  if (typeof value !== 'object') return typeof value;
  const record = value as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(record).slice(0, 80)) {
    if (depth >= 2) {
      fields[key] = child === null ? 'null' : Array.isArray(child) ? 'array' : typeof child;
    } else if (child !== null && typeof child === 'object') {
      fields[key] = describeWebhookShape(child, depth + 1);
    } else {
      fields[key] = child === null ? 'null' : typeof child;
    }
  }
  return { type: 'object', fields };
}

// ═══════════════════════════════════════════════════════════════════════════════
// HELPER: Store Raw Ingress Webhook Payload
// ═══════════════════════════════════════════════════════════════════════════════

export async function storeWebhookData(data: any): Promise<void> {
  try {
    const meta = extractWebhookMeta(data);
    const dateVal = meta.invoice?.invoiceDate || meta.invoice?.date || data.invoiceDate || data.date || data.createdAt || data.transactionDate;
    const parsedDate = String(meta.eventType??'').includes('INVOICE')
      ? await resolveInvoiceSaleTime(prisma,meta.invoice,meta.storeId??0).then(time=>time.occurredAt).catch(()=>null)
      : safeParseDate(dateVal);

    const mobileNo = meta.firstItem?.employeePhoneNo || meta.firstItem?.employeeContactNo || data.mobileNo || data.mobileNumber || data.phone || data.phoneNumber || null;
    const employeeCode = meta.firstItem?.employeeCode || data.employeeCode || data.code || data.empCode || data.hopkidCode || null;
    const billId = meta.billId;
    const amountVal = safeParseAmount(meta.amount || data.amount || data.saleAmount);
    const name = meta.customerName || meta.firstItem?.employeeName || data.employeeName || data.name || data.customerName || null;
    const description = meta.branchName || data.description || data.notes || (data.paymentMode ? `Payment: ${data.paymentMode}` : null);
    const storeId = meta.storeId;

    await prisma.hopkidWebhookLog.create({
      data: {
        mobileNo: mobileNo ? String(mobileNo) : null,
        employeeCode: employeeCode ? String(employeeCode) : null,
        amount: amountVal,
        billId: billId ? String(billId) : null,
        date: parsedDate,
        name: name ? String(name) : null,
        storeId,
        description: description ? String(description) : null,
        rawPayload: typeof data === 'string' ? data : JSON.stringify(data),
      },
    });
  } catch (error: any) {
    console.error('[HopKid Raw Store Error]:', error.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// HELPER: Group & Calculate Commission By Salesman for Invoices
// ═══════════════════════════════════════════════════════════════════════════════

export async function groupAndCalculateCommissionBySalesman(
  lineItems: any[],
  invoiceData: { invoiceNo: string; invoiceDate: string | Date; netAmount: number; metaStoreId?: number | null; meta?: ReturnType<typeof extractWebhookMeta>; defaultIdentifier?: string | null }
): Promise<Map<number, { salesman: any; totalAmount: number; totalCommission: number; effectiveRate: number; products: any[] }>> {
  const commissionMap = new Map<number, { salesman: any; totalAmount: number; totalCommission: number; effectiveRate: number; products: any[] }>();

  // Resolve the seller/store before looking up store-specific commission rules.
  const calculations = new Map<number, Awaited<ReturnType<typeof calculateInvoiceCommission>>>();

  for (let i = 0; i < lineItems.length; i++) {
    const lineItem = lineItems[i];

    try {
      const lineMeta = extractProductLineMeta(lineItem);
      const productName = lineMeta.productName || lineItem.name || 'Unknown Product';
      const productId = lineMeta.productId;

      const rawProdAmount =
        lineItem.productNetAmount ??
        lineItem.netAmountExTax ?? lineItem.netAmountInclTax ?? lineItem.taxableAmount ??
        lineItem.netAmount ??
        lineItem.amount ??
        lineItem.saleAmount ??
        lineItem.totalAmount ??
        lineItem.TotalAmount ??
        lineItem.total ??
        lineItem.Total ??
        lineItem.finalAmount ??
        lineItem.lineTotal ??
        lineItem.LineTotal ??
        (lineItem.price !== undefined && (lineItem.qty !== undefined || lineItem.quantity !== undefined)
          ? Number(lineItem.price) * Number(lineItem.qty ?? lineItem.quantity ?? 1)
          : undefined) ??
        (lineItems.length === 1 ? invoiceData.netAmount : 0);

      const productNetAmount = safeParseAmount(rawProdAmount) || (lineItems.length === 1 ? invoiceData.netAmount : 0);
      if (productNetAmount <= 0) continue;

      const employeeIdentifier =
        lineItem.employeeCode ||
        lineItem.code ||
        lineItem.empCode ||
        lineItem.hopkidCode ||
        lineItem.employeePhoneNo ||
        lineItem.employeeContactNo ||
        lineItem.mobileNo ||
        lineItem.mobileNumber ||
        lineItem.phone ||
        lineItem.phoneNumber ||
        lineItem.employeeName ||
        lineItem.name ||
        invoiceData.defaultIdentifier ||
        lineItem.employeeId ||
        lineItem.employeeID ||
        lineItem.SalesMan;

      if (!employeeIdentifier) {
        console.warn(`[Commission] Employee mapping failed\nBillId: ${invoiceData.invoiceNo}\nEmployee identifier received: None\nReason: No employee identifier found in product or invoice data`);
        continue;
      }

      let resolvedId = await resolveEmployeeId(employeeIdentifier);
      if (resolvedId === null && lineItem.employeePhoneNo) {
        resolvedId = await resolveEmployeeId(lineItem.employeePhoneNo);
      }
      if (resolvedId === null && lineItem.employeeName) {
        resolvedId = await resolveEmployeeId(lineItem.employeeName);
      }

      let salesman = null;
      if (resolvedId !== null) {
        salesman = await prisma.employee.findUnique({
          where: { id: resolvedId },
          include: {
            store: true, branch: true,
            commissionPolicies: {
              where: { isActive: true },
              orderBy: { priority: 'asc' },
            },
          },
        });
      }

      if (!salesman) {
        try {
          const rawName = lineItem.employeeName || lineItem.name || 'HopKid Employee';
          const nameParts = String(rawName).trim().split(' ');
          const firstName = nameParts[0] || 'HopKid';
          const lastName = nameParts.slice(1).join(' ') || 'Employee';
          const mobileNumber = lineItem.employeePhoneNo || lineItem.employeeContactNo || lineItem.mobileNo || null;
          const empCode = lineItem.employeeCode || lineItem.code || `HK_${String(employeeIdentifier).replace(/[^a-zA-Z0-9]/g, '')}`;

          salesman = await prisma.employee.create({
            data: {
              employeeCode: String(empCode),
              firstName,
              lastName,
              mobileNumber: mobileNumber ? String(mobileNumber) : null,
              status: 'active',
              source: 'HOPKID',
              commissionPercentage: (lineItem.commissionPercentage !== undefined && lineItem.commissionPercentage !== null && !isNaN(Number(lineItem.commissionPercentage)))
                ? Number(lineItem.commissionPercentage)
                : (lineMeta.directCommissionRate ?? null),
              storeId: invoiceData.metaStoreId,
            },
            include: {
              commissionPolicies: {
                where: { isActive: true },
                orderBy: { priority: 'asc' },
              },
            },
          });
        } catch (createErr: any) {
          console.error(`[Commission] Employee mapping failed\nBillId: ${invoiceData.invoiceNo}\nEmployee identifier received: ${employeeIdentifier}\nReason: ${createErr.message}`);
        }
      }

      if (!salesman) {
        console.error(`[Commission] Employee mapping failed\nBillId: ${invoiceData.invoiceNo}\nEmployee identifier received: ${employeeIdentifier}\nReason: Salesman could not be found or created`);
        continue;
      }

      const targetStoreId = await resolveInvoiceStore(prisma, {
        meta: {...invoiceData.meta, storeId: invoiceData.metaStoreId},
        aliases: [invoiceData.invoiceNo, invoiceData.meta?.invoiceNumber ?? ''],
        employee: salesman,
      });
      const calculationKey = targetStoreId ?? 0;
      let resolvedInvoice = calculations.get(calculationKey);
      if (!resolvedInvoice) {
        resolvedInvoice = await calculateInvoiceCommission(prisma, null, { eventType:'INVOICE_CREATED', data:{invoice:{
          ...(invoiceData.meta?.invoice??{}),
          invoiceId:invoiceData.invoiceNo,invoiceNo:invoiceData.invoiceNo,
          ...(invoiceTimestampField(invoiceData.meta?.invoice)?{}:{invoiceDate:invoiceData.invoiceDate instanceof Date?invoiceData.invoiceDate.toISOString():invoiceData.invoiceDate}),
          storeId:targetStoreId,netAmount:invoiceData.netAmount,lineItems,
        }}}, {storeId:calculationKey,at:new Date(),reference:invoiceData.invoiceNo});
        calculations.set(calculationKey, resolvedInvoice);
      }
      const resolvedLine = resolvedInvoice.productCommissionBreakdown[i];
      let commResult: {
        commissionAmount: number | null;
        commissionRate: number | null;
        policyId: number | null;
        appliedLevel: string;
        commissionState: string;
        missingReason: string | null;
      };

      if (resolvedLine?.commissionState === 'CONFIGURED' && resolvedLine?.commissionRate !== null && resolvedLine?.commissionRate !== undefined) {
        commResult = {
          commissionAmount: Number(resolvedLine.commissionAmount ?? 0),
          commissionRate: Number(resolvedLine.commissionRate),
          policyId: null,
          appliedLevel: 'SUBCATEGORY',
          commissionState: 'CONFIGURED',
          missingReason: null,
        };
      } else {
        // External invoices must use the same verified subcategory result as mobile reads.
        commResult = {
          commissionAmount: null,
          commissionRate: null,
          policyId: null,
          appliedLevel: 'UNRESOLVED',
          commissionState: resolvedLine?.commissionState ?? 'MISSING_CONFIGURATION',
          missingReason: resolvedLine?.missingReason ?? 'SUBCATEGORY_MAPPING_REQUIRED',
        };
      }

      const productCommission = commResult.commissionAmount ?? 0;
      const commissionRate = commResult.commissionRate;
      const appliedPolicyId = commResult.policyId;

      console.log(`[WEBHOOK_LINE_ITEM] Product: ${productName} (Cat: ${lineMeta.category || lineMeta.categoryId || 'None'}) | Level: ${commResult.appliedLevel} | Employee: ${salesman.employeeCode} (${salesman.firstName} ${salesman.lastName}) | Amount: ₹${productNetAmount} | Commission: ${commissionRate !== null ? `${commissionRate}%` : 'Unconfigured'} | CommAmount: ${commResult.commissionAmount !== null ? `₹${productCommission}` : 'None'}`);

      const isOld = parseIsOld(lineItem);
      const effectiveProdAmount = isOld ? -Math.abs(productNetAmount) : Math.abs(productNetAmount);
      const effectiveProdComm = commResult.commissionAmount !== null
        ? (isOld ? -Math.abs(productCommission) : Math.abs(productCommission))
        : null;

      const categoryDisplay = lineMeta.category || (lineMeta.categoryId ? `Category ${lineMeta.categoryId}` : null);

      const productSnapshot = {
        ...resolvedLine,
        ...((resolvedInvoice as any).saleOccurredAt?{saleOccurredAt:(resolvedInvoice as any).saleOccurredAt}:{}),
        commissionSource: commResult.appliedLevel,
        productID: productId,
        productName: resolvedLine?.productName ?? productName,
        sku: lineMeta.sku,
        category: categoryDisplay,
        categoryId: lineMeta.categoryId,
        variant: lineMeta.variant,
        subcategoryId: resolvedLine?.subcategoryId ?? lineMeta.subcategoryId ?? lineItem.subcategoryId ?? null,
        subcategoryName: resolvedLine?.subcategoryName ?? lineMeta.subcategoryName ?? lineItem.subcategoryName ?? null,
        quantity: Number(lineItem.quantity ?? lineItem.qty ?? lineItem.Qty ?? lineItem.Quantity ?? 1),
        saleAmount: effectiveProdAmount,
        productNetAmount: effectiveProdAmount,
        commissionRate: commResult.commissionRate,
        commissionAmount: effectiveProdComm,
        productCommission: effectiveProdComm,
        commissionState: commResult.commissionState,
        missingReason: commResult.missingReason,
        configurationMessage: resolvedLine?.configurationMessage ?? (commResult.missingReason === 'SUBCATEGORY_MAPPING_REQUIRED'
          ? 'Product subcategory is missing or has no verified mapping.'
          : commResult.missingReason ? 'Commission configuration requires review.' : null),
        policyId: appliedPolicyId,
        storeId: targetStoreId,
        appliedLevel: commResult.appliedLevel,
        isOld,
      };
      const existing = commissionMap.get(salesman.id);
      if (existing) {
        existing.totalAmount += effectiveProdAmount;
        if (effectiveProdComm !== null) existing.totalCommission += effectiveProdComm;
        existing.products.push(productSnapshot);
      } else {
        commissionMap.set(salesman.id, {
          salesman,
          totalAmount: effectiveProdAmount,
          totalCommission: effectiveProdComm !== null ? effectiveProdComm : 0,
          effectiveRate: null as any,
          products: [productSnapshot],
        });
      }
    } catch (productError: any) {
      if (productError.message === 'STORE_MAPPING_AMBIGUOUS') throw productError;
      console.error(`[Product ${i + 1}] ❌ Error processing product:`, productError.message);
      continue;
    }
  }

  for (const entry of commissionMap.values()) {
    const hasUnresolved = entry.products.some(p => p.commissionState !== 'CONFIGURED' || p.commissionRate === null || p.commissionRate === undefined);
    if (hasUnresolved) {
      entry.effectiveRate = null as any;
    } else {
      const distinctRates = new Set(entry.products.map(p => Number(p.commissionRate)));
      if (distinctRates.size === 1) {
        entry.effectiveRate = entry.products[0].commissionRate;
      } else {
        entry.effectiveRate =
          entry.totalAmount > 0
            ? Math.round(((entry.totalCommission / entry.totalAmount) * 100) * 100) / 100
            : 0;
      }
    }
  }

  return commissionMap;
}

// ═══════════════════════════════════════════════════════════════════════════════
// HELPER: Resolve Employee For Exchange Line Item
// ═══════════════════════════════════════════════════════════════════════════════

async function resolveEmployeeForExchangeItem(lineItem: any, fallbackEmployeeId: number | null): Promise<any> {
  const rawCode = lineItem.employeeCode || lineItem.salesmanCode || lineItem.empCode || lineItem.staffCode || lineItem.SalesManCode || lineItem.SalesmanCode || lineItem.EmployeeCode || lineItem.salesman?.code;
  const rawId = lineItem.employeeId || lineItem.salesmanId || lineItem.empId || lineItem.employeeID || lineItem.SalesManID || lineItem.salesman?.id;
  const rawName = lineItem.employeeName || lineItem.salesmanName || lineItem.empName || lineItem.SalesManName || lineItem.SalesmanName || lineItem.salesman?.name || lineItem.name;
  const rawPhone = lineItem.employeePhoneNo || lineItem.phone || lineItem.mobileNo || lineItem.mobileNumber || lineItem.salesman?.phone;

  if (rawCode) {
    const codeStr = String(rawCode).trim();
    const emp = await prisma.employee.findFirst({
      where: {
        OR: [
          { employeeCode: codeStr },
          { employeeCode: codeStr.toUpperCase() },
          { employeeID: codeStr },
        ]
      }
    }).catch(() => null);
    if (emp) return emp;
  }

  if (rawId) {
    const numId = Number(rawId);
    if (!isNaN(numId) && numId > 0) {
      const emp = await prisma.employee.findUnique({ where: { id: numId } }).catch(() => null);
      if (emp) return emp;
    }
    const strId = String(rawId).trim();
    const emp = await prisma.employee.findFirst({
      where: {
        OR: [
          { employeeID: strId },
          { employeeCode: strId }
        ]
      }
    }).catch(() => null);
    if (emp) return emp;
  }

  if (rawPhone) {
    const cleanPhone = String(rawPhone).replace(/\D/g, '').slice(-10);
    if (cleanPhone.length >= 10) {
      const emp = await prisma.employee.findFirst({
        where: {
          OR: [
            { mobileNumber: cleanPhone },
            { mobileNumber: `+91${cleanPhone}` },
            { mobileNumber: { contains: cleanPhone } }
          ]
        }
      }).catch(() => null);
      if (emp) return emp;
    }
  }

  if (rawName && typeof rawName === 'string' && rawName.trim().length > 0) {
    const trimmedName = rawName.trim();
    const parts = trimmedName.split(/\s+/);
    const firstName = parts[0] || '';
    const lastName = parts.slice(1).join(' ') || '';

    const emp = await prisma.employee.findFirst({
      where: {
        OR: [
          { firstName: { contains: trimmedName, mode: 'insensitive' as const } },
          { lastName: { contains: trimmedName, mode: 'insensitive' as const } },
          ...(firstName && lastName ? [
            {
              AND: [
                { firstName: { contains: firstName, mode: 'insensitive' as const } },
                { lastName: { contains: lastName, mode: 'insensitive' as const } }
              ]
            }
          ] : [])
        ]
      }
    }).catch(() => null);
    if (emp) return emp;
  }

  if (rawCode || rawName) {
    try {
      const codeToUse = String(rawCode || `EMP-${Date.now()}`).trim().toUpperCase();
      const nameStr = String(rawName || codeToUse).trim();
      const parts = nameStr.split(/\s+/);
      const fName = parts[0] || 'Salesman';
      const lName = parts.slice(1).join(' ') || '';

      const createdEmp = await prisma.employee.create({
        data: {
          employeeCode: codeToUse,
          firstName: fName,
          lastName: lName,
          designation: 'Salesman',
          status: 'active',
          source: 'HOPKID_EXCHANGE'
        }
      });
      return createdEmp;
    } catch (createErr: any) {
      console.warn('[SalesExchange] ⚠️ Could not auto-create employee for lineItem:', createErr.message);
    }
  }

  if (fallbackEmployeeId) {
    return prisma.employee.findUnique({ where: { id: fallbackEmployeeId } }).catch(() => null);
  }

  return null;
}

// ═══════════════════════════════════════════════════════════════════════════════
// 1️⃣ INVOICE CREATED & 2️⃣ INVOICE UPDATED PROCESSORS
// ═══════════════════════════════════════════════════════════════════════════════

export async function processInvoiceCreated(payload: any, eventId?: string | null): Promise<void> {
  await processInvoiceInternal(payload, 'INVOICE_CREATED', eventId);
}

export async function processInvoiceUpdated(payload: any, eventId?: string | null): Promise<void> {
  await processInvoiceInternal(payload, 'INVOICE_UPDATED', eventId);
}

/**
 * Shared core for Invoice processing (Created / Updated)
 *
 * COMMISSION DUPLICATION FIX:
 * - INVOICE_CREATED: Uses a pre-upsert timestamp sentinel to detect whether the
 *   commissionTransaction.upsert was a true CREATE or a race-condition UPDATE.
 *   Wallet credits are ONLY issued on true creates, preventing double-crediting.
 * - INVOICE_UPDATED: Computes delta (newCommission - oldCommission) and only
 *   adjusts the wallet by the incremental difference.
 * - Both paths are fully idempotent: re-processing the same webhook produces
 *   zero net wallet change.
 */
async function processInvoiceInternal(rawSalesData: any, targetEventType: string, eventIdParam?: string | null): Promise<void> {
  let effectiveData = rawSalesData;
  let meta = extractWebhookMeta(effectiveData);

  const invoice = meta.invoice || {};
  const lineItems = meta.lineItems || [];

  if ((meta.amount === 0 || meta.lineItems.length === 0 || !meta.employeeIdentifier) && (meta.billId || meta.eventId)) {
    const searchId = meta.billId || meta.eventId;
    const fetchedInvoice = await fetchHopkidInvoiceDetails(searchId as string);

    if (fetchedInvoice) {
      effectiveData = {
        ...(typeof rawSalesData === 'object' ? rawSalesData : {}),
        fetchedData: fetchedInvoice,
        data: fetchedInvoice.data || fetchedInvoice,
      };
      meta = extractWebhookMeta(effectiveData);
    }
  }

  // A held (parked) bill is not a sale yet. It is paid and counted only once it arrives as a real
  // invoice, so it must not create a commission record.
  const heldStatus = String(invoice.status ?? effectiveData?.status ?? effectiveData?.data?.invoice?.status ?? '').trim().toUpperCase();
  if (heldStatus === 'HOLD' || heldStatus === 'ON_HOLD' || heldStatus === 'ONHOLD') {
    console.log(`[WEBHOOK_INVOICE] Skipping held bill ${meta.invoiceNumber || meta.billId || ''}: not a sale until it becomes an invoice`);
    return;
  }

  const isUuidStr = (s?: any) => /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/i.test(String(s || ''));
  const primaryBillId =
    meta.billId ||
    (invoice.billNumber && !isUuidStr(invoice.billNumber) ? String(invoice.billNumber) : null) ||
    (invoice.billNo && !isUuidStr(invoice.billNo) ? String(invoice.billNo) : null) ||
    (invoice.invoiceNo && !isUuidStr(invoice.invoiceNo) ? String(invoice.invoiceNo) : null) ||
    (invoice.invoiceNumber && !isUuidStr(invoice.invoiceNumber) ? String(invoice.invoiceNumber) : null) ||
    (invoice.invoiceId && !isUuidStr(invoice.invoiceId) ? String(invoice.invoiceId) : null) ||
    (meta.eventId ? String(meta.eventId) : null) ||
    (invoice.invoiceId ? String(invoice.invoiceId) : null) ||
    `BILL-${Date.now()}`;
  const primaryAmount = meta.amount || invoice.netAmount || 0;

  let itemsToProcess: any[] = [];
  if (meta.lineItems && meta.lineItems.length > 0) {
    itemsToProcess = meta.lineItems;
  } else if (meta.salesmen && meta.salesmen.length > 0) {
    itemsToProcess = meta.salesmen.map((s, idx) => ({
      productID: s.productId ?? s.productID ?? null,
      productName: s.productName ?? 'Product details unavailable',
      productNetAmount: safeParseAmount(s.amount ?? s.saleAmount ?? s.applicableAmount ?? (primaryAmount * (s.percentage || s.sharePercent || 0) / 100)),
      employeeCode: s.employeeCode || s.code || s.empCode || s.employeeId || s.salesmanCode || s.id,
      employeeName: s.employeeName || s.name || s.salesmanName,
      employeePhoneNo: s.employeePhoneNo || s.mobileNo || s.phone,
      isOld: s.isOld ?? s.IsOld,
    }));
  } else {
    itemsToProcess = [effectiveData];
  }

  const resolvedEventId = eventIdParam || meta.eventId || null;

  console.log(`[WEBHOOK_INVOICE] invoiceNo: ${meta.invoiceNumber || primaryBillId} | branchName: ${meta.branchName || 'N/A'} | netAmount: ₹${primaryAmount} | customerName: ${meta.customerName ?? 'N/A'} | customerPhone: ${meta.customerPhone ?? 'N/A'}`);

  const dateStr = invoiceTimestampField(meta.invoice)?.value;
  // Receipt time is only persistence metadata when source sale time is unresolved.
  let validDate = new Date();

  const commissionMap = await groupAndCalculateCommissionBySalesman(itemsToProcess, {
    invoiceNo: String(primaryBillId),
    invoiceDate: typeof dateStr==='string'||dateStr instanceof Date?dateStr:'',
    netAmount: primaryAmount,
    metaStoreId: meta.storeId,
    meta,
    defaultIdentifier: meta.employeeIdentifier,
  });

  const verifiedSaleTimes=[...commissionMap.values()].flatMap(group=>group.products.map(product=>product.saleOccurredAt).filter(Boolean));
  if(verifiedSaleTimes.length) validDate=new Date(verifiedSaleTimes[0]);

  const invoiceStatus = (invoice.status || effectiveData.status || 'ACTIVE').toUpperCase();
  const isCancelledOrReturned = invoiceStatus === 'CANCELLED' || invoiceStatus === 'CANCEL' || invoiceStatus === 'RETURNED' || invoiceStatus === 'RETURN' || invoiceStatus === 'INACTIVE';
  const targetSalesStatus = isCancelledOrReturned ? (invoiceStatus.includes('RETURN') ? 'RETURNED' : 'CANCELLED') : 'ACTIVE';
  const targetCommStatus = isCancelledOrReturned ? 'REJECTED' : 'APPROVED';

  const billIdKey = String(primaryBillId);
  const numericBillId = getNumericInvoiceNumber({ billId: billIdKey, invoiceNumber: invoice.invoiceNumber, id: resolvedEventId });
  const billDisplayTag = numericBillId > 0 ? `#${numericBillId}` : (meta.billId ? `#${meta.billId}` : `#${billIdKey}`);
  const affectedEmployeeIds: number[] = [];
  let processedSalesCount = 0;

  console.log(`\n[Commission Audit] ═══════════════════════════════════════════════════`);
  console.log(`[Commission Audit] Event: ${targetEventType} | BillId: ${billIdKey} (${billDisplayTag}) | EventId: ${resolvedEventId || 'N/A'}`);
  console.log(`[Commission Audit] Incoming Amount: ₹${primaryAmount} | Status: ${invoiceStatus}`);
  console.log(`[Commission Audit] ═══════════════════════════════════════════════════`);

  console.log(`\n[COMMISSION DEBUG]`);
  console.log(`Bill ID: ${billIdKey} (${billDisplayTag})`);
  console.log(`Invoice: ${invoice.invoiceNumber || invoice.invoiceNo || billIdKey}`);
  console.log(`Salesmen Count: ${commissionMap.size}`);
  console.log(`Salesmen: ${Array.from(commissionMap.values()).map(c => `${c.salesman.firstName} ${c.salesman.lastName} (${c.salesman.employeeCode || c.salesman.id})`).join(', ')}`);
  console.log(`Employee IDs: ${Array.from(commissionMap.keys()).join(', ')}`);
  console.log(`Applicable Amounts: ${Array.from(commissionMap.values()).map(c => `₹${c.totalAmount}`).join(', ')}`);

  await prisma.$transaction(async (tx) => {
    // Lock the invoice even when no transaction row exists yet (concurrent first delivery).
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${billIdKey}, 0))::text AS locked`;
    // Serialize invoice updates with review so an approval cannot be overwritten using a stale status.
    await tx.$queryRaw`SELECT id FROM "CommissionTransaction" WHERE "billId"=${billIdKey} ORDER BY id FOR UPDATE`;
    const existingTransactions = await tx.commissionTransaction.findMany({
      where: { billId: billIdKey }
    });

    const activeSalesmanIds = new Set<number>();

    for (const [salesmanId, commissionData] of commissionMap.entries()) {
      activeSalesmanIds.add(salesmanId);
      const salesman = commissionData.salesman;

      const saleAmount = Math.round(commissionData.totalAmount * 100) / 100;
      const incompleteCommission = commissionData.products.some(p => p.commissionState !== 'CONFIGURED' || p.commissionRate === null || p.commissionRate === undefined);
      const commAmt = incompleteCommission ? 0 : Math.round(commissionData.totalCommission * 100) / 100;
      const invoiceCommissionStatus = isCancelledOrReturned ? 'REJECTED' : incompleteCommission ? 'PENDING' : 'APPROVED';
      // Persist exactly the verified store used for each subcategory calculation.
      const targetStoreId = commissionData.products[0]?.storeId ?? null;
      const targetPolicyId = commissionData.products[0]?.policyId ?? null;
      const productNamesSummary = commissionData.products.map(p => p.productName).filter(Boolean).join(', ');
      const isUpdate = targetEventType === 'INVOICE_UPDATED' || existingTransactions.some(t => t.employeeId === salesman.id);
      
      const noteText = `HopKid Invoice ${billDisplayTag}${productNamesSummary ? ` - Products: ${productNamesSummary}` : ''}${isUpdate ? ' (Updated)' : ''}`;

      console.log({
        invoiceId: invoice.invoiceId || invoice.id || billIdKey,
        billNumber: numericBillId,
        hopkidInvoiceNumber: `HopKid Invoice ${billDisplayTag}`
      });

      const existingTx = existingTransactions.find(t => t.employeeId === salesman.id);

      const oldSaleAmount = existingTx ? existingTx.saleAmount : 0;
      const oldCommission = existingTx ? existingTx.commissionAmount : 0;
      const newSaleAmount = isCancelledOrReturned ? 0 : saleAmount;
      const newCommissionAmount = isCancelledOrReturned ? 0 : commAmt;

      console.log(`\n[COMMISSION CALCULATION]`);
      console.log(`Bill: ${billIdKey} (${billDisplayTag})`);
      console.log(`Employee: ${salesman.employeeCode || salesman.id} (${salesman.firstName} ${salesman.lastName})`);
      console.log(`Old Amount: ₹${oldSaleAmount}`);
      console.log(`New Amount: ₹${newSaleAmount}`);
      console.log(`Applicable Amount: ₹${newSaleAmount}`);
      console.log(`Total Commission: ₹${newCommissionAmount}`);
      console.log(`IsOld: ${commissionData.products.some(p => p.isOld) ? 1 : 0}`);
      console.log(`Event Type: ${targetEventType}`);

      // An approved bill follows the POS's updated amount (wallet gets the difference below).
      // Paid rows, and updates whose commission can't be fully calculated, stay review-only.
      if (existingTx && !isCancelledOrReturned && (existingTx.status === 'PAID' || (existingTx.status === 'APPROVED' && incompleteCommission))) {
        if (Math.abs(existingTx.commissionAmount-commAmt)>0.005 || Math.abs(existingTx.saleAmount-saleAmount)>0.005) {
          const reason=`Approved invoice change requires accounting adjustment review (event ${resolvedEventId??targetEventType})`;
          if(!await tx.commissionHistory.findFirst({where:{transactionId:existingTx.id,action:'REVIEW_REQUIRED',reason}})) await tx.commissionHistory.create({data:{transactionId:existingTx.id,employeeId:existingTx.employeeId,action:'REVIEW_REQUIRED',previousStatus:existingTx.status,newStatus:existingTx.status,previousAmount:existingTx.commissionAmount,newAmount:existingTx.commissionAmount,reason}});
        }
        continue;
      }
      if (existingTx) {
        // ═══════════════════════════════════════════════════════════════
        // INVOICE UPDATED / EXISTING RECORD PATH
        // Preserves Old Commission + New Commission = Total Commission Earned
        // Wallet gets incremental delta (newCommission - oldCommission)
        // ═══════════════════════════════════════════════════════════════
        const effectiveRate = incompleteCommission
          ? null
          : (commissionData.effectiveRate !== null && commissionData.effectiveRate !== undefined
              ? commissionData.effectiveRate
              : (newSaleAmount > 0 && commAmt > 0 ? Math.round(((commAmt / newSaleAmount) * 100) * 100) / 100 : 0));
        const oldComm = existingTx.commissionAmount;
        const newComm = commAmt;
        const totalCommissionEarned = isCancelledOrReturned ? 0 : newComm;
        const commDelta = Math.round((totalCommissionEarned - oldCommission) * 100) / 100;
        const saleDelta = newSaleAmount - oldSaleAmount;

        console.log(`[Invoice Updated]\nBillId: ${billIdKey}\nOld Amount: ₹${oldSaleAmount}\nNew Amount: ₹${newSaleAmount}\nFinal Amount: ₹${newSaleAmount}`);
        console.log(`[Commission]\nEmployee: ${salesman.employeeCode || salesman.id}\nOld Commission: ₹${oldComm}\nNew Commission: ₹${newComm}\nTotal Commission Earned: ₹${totalCommissionEarned}\nEffective Rate: ${effectiveRate}%`);
        console.log(`[Commission Audit] UPDATE path | BillId: ${billIdKey} | EmployeeId: ${salesman.id}`);
        console.log(`[Commission Audit]   oldAmount: ₹${oldSaleAmount}`);
        console.log(`[Commission Audit]   newAmount: ₹${newSaleAmount}`);
        console.log(`[Commission Audit]   differenceAmount: ₹${saleDelta}`);
        console.log(`[Commission Audit]   oldCommission: ₹${oldComm}`);
        console.log(`[Commission Audit]   incrementalCommission: ₹${commDelta}`);
        console.log(`[Commission Audit]   totalCommission: ₹${totalCommissionEarned}`);
        console.log(`[Commission Audit]   effectiveRate: ${effectiveRate}%`);
        console.log(`[Commission Audit]   eventId: ${resolvedEventId || 'N/A'}`);

        const updateNoteText = `HopKid Invoice ${billDisplayTag}${productNamesSummary ? ` - Products: ${productNamesSummary}` : ''} (Updated: Old Amount: ₹${oldSaleAmount}, New Amount: ₹${newSaleAmount}, Diff: ${saleDelta >= 0 ? '+' : ''}₹${saleDelta})`;

        await tx.commissionTransaction.update({
          where: { id: existingTx.id },
          data: {
            saleAmount: newSaleAmount,
            commissionAmount: totalCommissionEarned,
            commissionPercent: effectiveRate,
            oldAmount: oldSaleAmount,
            newAmount: newSaleAmount,
            oldCommission: oldComm,
            newCommission: newComm,
            commissionDifference: commDelta,
            eventType: targetEventType,
            status: invoiceCommissionStatus,
            notes: updateNoteText,
            productBreakdown: isCancelledOrReturned ? [] : commissionData.products,
            updatedAt: new Date(),
          },
        });

        const existingSale = await tx.sales.findFirst({
          where: { billId: billIdKey, employeeId: salesman.id }
        });

        if (existingSale) {
          await tx.sales.update({
            where: { id: existingSale.id },
            data: {
              netAmount: newSaleAmount,
              saleDate: validDate,
              status: targetSalesStatus,
              description: updateNoteText,
              updatedAt: new Date(),
            },
          });
        } else {
          await tx.sales.create({
            data: {
              billId: billIdKey,
              employeeId: salesman.id,
              netAmount: newSaleAmount,
              saleDate: validDate,
              status: targetSalesStatus,
              source: 'HOPKID',
              description: updateNoteText,
            },
          });
        }

        console.log(`[Invoice Updated]\nBillId: ${billIdKey}\nAmount: ₹${newSaleAmount}\nEmployee(s): ${salesman.employeeCode || salesman.id} (${salesman.firstName} ${salesman.lastName})`);
        console.log(`[Commission]\neventId: ${resolvedEventId || 'N/A'}\ninvoiceId: ${billIdKey}\nemployeeId: ${salesman.id}\nemployeeName: ${salesman.firstName} ${salesman.lastName}\nstoreId: ${targetStoreId || 'N/A'}\nisOld: 0\noldAmount: ${oldSaleAmount}\nnewAmount: ${newSaleAmount}\ncommissionRate: ${effectiveRate}%\noldCommission: ${oldComm}\nnewCommission: ${newComm}\ntotalCommission: ${totalCommissionEarned}\ncommissionAdjustment: ${commDelta >= 0 ? '+' : ''}${commDelta}`);
        console.log(`[WEBHOOK_PERSISTED] (UPDATE) dbRecordId: ${existingTx.id} | invoiceNo: ${existingTx.invoiceNumber || meta.invoiceNumber || billIdKey} | employeeCode: ${salesman.employeeCode || salesman.id} | commissionAmount: ₹${totalCommissionEarned}`);

        // Wallet adjustment for commission delta ONLY
        if (commDelta !== 0) {
          console.log(`[Commission Audit]   Wallet adjustment: ${commDelta > 0 ? '+' : ''}₹${commDelta}`);
          await updateEmployeeWalletCommission(
            salesman.id,
            Math.abs(commDelta),
            commDelta > 0,
            `Commission Adjustment - HopKid Invoice ${billDisplayTag} (₹${oldSaleAmount} → ₹${newSaleAmount}, diff: ₹${saleDelta})`,
            commDelta > 0 ? 'Commission Earned' : 'Commission Reversed',
            tx
          );
        } else {
          console.log(`[Commission Audit]   Wallet adjustment: NONE (delta=0, idempotent re-processing)`);
        }
      } else {
        // ═══════════════════════════════════════════════════════════════
        // INVOICE CREATED / NEW RECORD PATH
        // ═══════════════════════════════════════════════════════════════
        const finalSaleAmount = isCancelledOrReturned ? 0 : saleAmount;
        const effectiveRate = incompleteCommission
          ? null
          : (commissionData.effectiveRate !== null && commissionData.effectiveRate !== undefined
              ? commissionData.effectiveRate
              : (finalSaleAmount > 0 && commAmt > 0 ? Math.round(((commAmt / finalSaleAmount) * 100) * 100) / 100 : 0));
        const finalCommAmount = isCancelledOrReturned ? 0 : commAmt;

        const existingTxInDb = await tx.commissionTransaction.findFirst({
          where: { billId: billIdKey, employeeId: salesman.id }
        });

        let upsertedTx: any;
        let wasCreated = false;

        if (existingTxInDb && ['APPROVED','PAID'].includes(existingTxInDb.status) && !isCancelledOrReturned) continue;
        if (existingTxInDb) {
          upsertedTx = await tx.commissionTransaction.update({
            where: { id: existingTxInDb.id },
            data: {
              saleAmount: finalSaleAmount,
              commissionAmount: finalCommAmount,
              commissionPercent: effectiveRate,
              oldAmount: existingTxInDb.saleAmount || 0,
              newAmount: finalSaleAmount,
              oldCommission: existingTxInDb.commissionAmount || 0,
              newCommission: finalCommAmount,
              commissionDifference: finalCommAmount - (existingTxInDb.commissionAmount || 0),
              eventType: targetEventType || 'INVOICE_CREATED',
              status: invoiceCommissionStatus,
              notes: noteText,
              productBreakdown: isCancelledOrReturned ? [] : commissionData.products,
              updatedAt: new Date(),
            },
          });
        } else {
          const invNum = String(meta.invoiceNumber || invoice.invoiceNumber || invoice.invoiceNo || (meta.billId ? `HWM-${meta.billId}` : billIdKey));
          upsertedTx = await tx.commissionTransaction.create({
            data: {
              employeeId: salesman.id,
              storeId: targetStoreId,
              policyId: targetPolicyId,
              saleAmount: finalSaleAmount,
              commissionType: 'PERCENTAGE',
              commissionPercent: effectiveRate,
              commissionAmount: finalCommAmount,
              oldAmount: 0,
              newAmount: finalSaleAmount,
              oldCommission: 0,
              newCommission: finalCommAmount,
              commissionDifference: finalCommAmount,
              eventType: targetEventType || 'INVOICE_CREATED',
              billId: billIdKey,
              invoiceNumber: invNum,
              status: invoiceCommissionStatus,
              notes: noteText,
              productBreakdown: isCancelledOrReturned ? [] : commissionData.products,
              createdAt: validDate,
            },
          });
          wasCreated = true;
        }

        const existingSaleInDb = await tx.sales.findFirst({
          where: { billId: billIdKey, employeeId: salesman.id }
        });

        if (existingSaleInDb) {
          await tx.sales.update({
            where: { id: existingSaleInDb.id },
            data: {
              netAmount: finalSaleAmount,
              saleDate: validDate,
              status: targetSalesStatus,
              description: noteText,
              updatedAt: new Date(),
            },
          });
        } else {
          await tx.sales.create({
            data: {
              billId: billIdKey,
              employeeId: salesman.id,
              netAmount: finalSaleAmount,
              saleDate: validDate,
              status: targetSalesStatus,
              source: 'HOPKID',
              description: noteText,
            },
          });
        }

        console.log(`[Invoice Created]\nBillId: ${billIdKey}\nAmount: ₹${finalSaleAmount}\nEmployee(s): ${salesman.employeeCode || salesman.id} (${salesman.firstName} ${salesman.lastName})`);
        console.log(`[Commission]\neventId: ${resolvedEventId || 'N/A'}\ninvoiceId: ${billIdKey}\nemployeeId: ${salesman.id}\nemployeeName: ${salesman.firstName} ${salesman.lastName}\nstoreId: ${targetStoreId || 'N/A'}\nisOld: 0\noldAmount: 0\nnewAmount: ${finalSaleAmount}\ncommissionRate: ${effectiveRate}%\noldCommission: 0\nnewCommission: ${finalCommAmount}\ncommissionAdjustment: +${finalCommAmount}\nfinalCommission: ${finalCommAmount}`);
        console.log(`[Commission Audit] CREATE path | BillId: ${billIdKey} | EmployeeId: ${salesman.id}`);
        console.log(`[Commission Audit]   oldAmount: ₹0`);
        console.log(`[Commission Audit]   newAmount: ₹${finalSaleAmount}`);
        console.log(`[Commission Audit]   differenceAmount: ₹${finalSaleAmount}`);
        console.log(`[Commission Audit]   oldCommission: ₹0`);
        console.log(`[Commission Audit]   incrementalCommission: ₹${finalCommAmount}`);
        console.log(`[Commission Audit]   finalCommission: ₹${finalCommAmount}`);
        console.log(`[Commission Audit]   eventId: ${resolvedEventId || 'N/A'}`);
        console.log(`[WEBHOOK_PERSISTED] (CREATE) dbRecordId: ${upsertedTx?.id || 'new'} | invoiceNo: ${meta.invoiceNumber || billIdKey} | employeeCode: ${salesman.employeeCode || salesman.id} | commissionAmount: ₹${finalCommAmount}`);

        if (invoiceCommissionStatus==='APPROVED' && finalCommAmount > 0) {
          if (wasCreated) {
            console.log(`[Commission Audit]   Wallet credit: +₹${finalCommAmount} (new commission)`);
            await updateEmployeeWalletCommission(
              salesman.id,
              finalCommAmount,
              true,
              `Commission Earned - HopKid Invoice ${billDisplayTag}`,
              'Commission Earned',
              tx
            );
          } else {
            console.log(`[Commission Audit]   Wallet credit: SKIPPED (race condition — record already existed, concurrent request should have credited)`);
          }
        }
      }

      processedSalesCount++;
      affectedEmployeeIds.push(salesman.id);
    }

    // Handle salesmen removed during an Invoice Updated event
    for (const oldTx of existingTransactions) {
      if (!isCancelledOrReturned && ['APPROVED','PAID'].includes(oldTx.status)) continue;
      if (!activeSalesmanIds.has(oldTx.employeeId) && (oldTx.commissionAmount > 0 || oldTx.saleAmount > 0)) {
        const reversedCommission = oldTx.commissionAmount;

        console.log(`[Commission Audit] REMOVAL path | BillId: ${billIdKey} | EmployeeId: ${oldTx.employeeId}`);
        console.log(`[Commission Audit]   Reversing commission: ₹${reversedCommission}`);

        await tx.commissionTransaction.update({
          where: { id: oldTx.id },
          data: {
            saleAmount: 0,
            commissionAmount: 0,
            oldAmount: oldTx.saleAmount,
            newAmount: 0,
            oldCommission: oldTx.commissionAmount,
            newCommission: 0,
            commissionDifference: -oldTx.commissionAmount,
            eventType: 'INVOICE_UPDATED',
            status: 'REJECTED',
            notes: `HopKid Invoice ${billDisplayTag} (Removed on Update)`,
            productBreakdown: [],
            updatedAt: new Date(),
          },
        });

        const existingSaleToRemove = await tx.sales.findFirst({
          where: { billId: billIdKey, employeeId: oldTx.employeeId }
        });

        if (existingSaleToRemove) {
          await tx.sales.update({
            where: { id: existingSaleToRemove.id },
            data: {
              netAmount: 0,
              status: 'CANCELLED',
              description: `HopKid Invoice ${billDisplayTag} (Removed on Update)`,
              updatedAt: new Date(),
            },
          });
        } else {
          await tx.sales.create({
            data: {
              billId: billIdKey,
              employeeId: oldTx.employeeId,
              netAmount: 0,
              saleDate: validDate,
              status: 'CANCELLED',
              source: 'HOPKID',
              description: `HopKid Invoice ${billDisplayTag} (Removed on Update)`,
            },
          });
        }

        if (reversedCommission > 0) {
          await updateEmployeeWalletCommission(
            oldTx.employeeId,
            reversedCommission,
            false,
            `Commission Reversed - Removed from HopKid Invoice ${billDisplayTag}`,
            'Commission Reversed',
            tx
          );
        }

        affectedEmployeeIds.push(oldTx.employeeId);
      }
    }
  });

  // Post-transaction: Broadcast real-time updates and recalculate monthly totals
  for (const [salesmanId, commissionData] of commissionMap.entries()) {
    try {
      const saleAmount = Math.round(commissionData.totalAmount * 100) / 100;
      const incompleteCommission=commissionData.products.some(p=>p.commissionState!=='CONFIGURED');
      const commAmt = incompleteCommission?0:Math.round(commissionData.totalCommission * 100) / 100;
      const invoiceCommissionStatus = isCancelledOrReturned?'REJECTED':incompleteCommission?'PENDING':'APPROVED';
      await broadcastCommissionEvent(salesmanId, {
        success: true,
        eventType: targetEventType,
        billId: billIdKey,
        amount: isCancelledOrReturned ? 0 : saleAmount,
        commission: isCancelledOrReturned ? 0 : commAmt,
        employeeId: salesmanId,
        createdAt: validDate.toISOString(),
      });
    } catch (bcErr: any) {
      console.warn(`[Broadcast Warning] Failed for salesman ${salesmanId}:`, bcErr.message);
    }
  }

  // Recalculate monthly commission for all affected employees
  const monthKey = `${validDate.getFullYear()}-${String(validDate.getMonth() + 1).padStart(2, '0')}`;
  for (const empId of affectedEmployeeIds) {
    try {
      const calculation = await CommissionService.calculateMonthlyCommission(empId, monthKey);
      await CommissionService.upsertMonthlyCommission(empId, monthKey, calculation);
    } catch (recalcErr: any) {
      console.warn(`[Commission Recalc Warning] Failed for Employee ${empId}:`, recalcErr.message);
    }
  }

  console.log(`[Commission Audit] ✅ Completed ${targetEventType} for ${billIdKey} | ${processedSalesCount} salesman(s) processed`);
}

// ═══════════════════════════════════════════════════════════════════════════════
// 3️⃣ CREDIT NOTE CREATED PROCESSOR
// ═══════════════════════════════════════════════════════════════════════════════

export async function processCreditNoteCreated(payload: any, eventId?: string | null): Promise<void> {
  const data = payload.data || payload;
  const creditNote = data.creditNote || payload.creditNote || data;
  const lineItems = data.lineItems || creditNote.lineItems || payload.lineItems || data.CreditNoteProducts || creditNote.CreditNoteProducts || [];

  if (!creditNote) {
    throw new Error('Invalid payload: missing creditNote data');
  }

  const creditNoteNo = String(creditNote.creditNoteNo || creditNote.CNNo || creditNote.number || `CN-${Date.now()}`);
  const invoiceNo = String(creditNote.invoiceNo || creditNote.invoiceNumber || creditNote.billId || '');
  const totalAmount = Number(creditNote.totalAmount || creditNote.creditAmount || creditNote.amount || 0);

  const creditNoteRecord = await prisma.creditNote.upsert({
    where: { creditNoteNo: creditNoteNo },
    update: {
      invoiceNo: invoiceNo,
      creditDate: new Date(creditNote.creditDate || creditNote.date || new Date()),
      creditAmount: totalAmount,
      creditReason: creditNote.reason || creditNote.creditReason || 'Not specified',
      status: 'ACTIVE',
      updatedAt: new Date(),
    },
    create: {
      creditNoteNo: creditNoteNo,
      invoiceNo: invoiceNo,
      creditDate: new Date(creditNote.creditDate || creditNote.date || new Date()),
      creditAmount: totalAmount,
      creditReason: creditNote.reason || creditNote.creditReason || 'Not specified',
      status: 'ACTIVE',
    }
  });

  const employeeCommissionMap = new Map<number, { employee: any; totalReturnAmount: number }>();
  let firstEmpId: number | null = null;

  for (const lineItem of lineItems) {
    try {
      let employee: any = null;

      if (lineItem.employeeCode) {
        employee = await prisma.employee.findUnique({
          where: { employeeCode: String(lineItem.employeeCode) }
        }).catch(() => null);
      }

      if (!employee && lineItem.employeePhoneNo) {
        const cleanPhone = String(lineItem.employeePhoneNo).replace(/[^0-9]/g, '').slice(-10);
        employee = await prisma.employee.findFirst({
          where: { mobileNumber: { contains: cleanPhone } }
        }).catch(() => null);
      }

      if (!employee && invoiceNo) {
        const originalSale = await prisma.sales.findFirst({
          where: { billId: { contains: invoiceNo } },
          include: { employee: true }
        });
        if (originalSale) employee = originalSale.employee;
      }

      if (!employee) continue;
      if (!firstEmpId) firstEmpId = employee.id;

      const returnedAmount = Number(lineItem.creditAmount || lineItem.amount || lineItem.productNetAmount || 0);
      const prodId = String(lineItem.productID || lineItem.productId || lineItem.name || 'ITEM');

      const existingItem = await prisma.creditNoteLine.findFirst({
        where: {
          creditNoteId: creditNoteRecord.id,
          productId: prodId
        }
      });

      if (!existingItem) {
        await prisma.creditNoteLine.create({
          data: {
            creditNoteId: creditNoteRecord.id,
            productId: prodId,
            productDescription: String(lineItem.productName || lineItem.name || 'Product'),
            creditAmount: returnedAmount,
            commissionAdjustment: (returnedAmount * (employee.commissionPercentage || 0)) / 100,
            employeeId: employee.id,
            reason: creditNote.reason || 'Return'
          }
        });
      }

      if (!employeeCommissionMap.has(employee.id)) {
        employeeCommissionMap.set(employee.id, {
          employee: employee,
          totalReturnAmount: 0
        });
      }

      const empData = employeeCommissionMap.get(employee.id)!;
      empData.totalReturnAmount += returnedAmount;
    } catch (itemError: any) {
      console.error('[CreditNote LineItem] ❌ Error:', itemError.message);
      continue;
    }
  }

  // Record commission transaction with difference calculation: Difference Amount = CN Amount - Original Bill Amount
  for (const [empId, empData] of employeeCommissionMap.entries()) {
    try {
      // Find original bill transaction
      let originalTx: any = null;
      if (invoiceNo) {
        originalTx = await prisma.commissionTransaction.findFirst({
          where: {
            OR: [
              { invoiceNumber: invoiceNo },
              { billId: invoiceNo },
              { billId: `HWM-${invoiceNo}` },
              { billId: invoiceNo.replace(/^HWM-/, '') },
            ],
            employeeId: empId,
          },
          orderBy: { id: 'desc' },
        });

        if (!originalTx) {
          originalTx = await prisma.commissionTransaction.findFirst({
            where: {
              OR: [
                { invoiceNumber: invoiceNo },
                { billId: invoiceNo },
                { billId: `HWM-${invoiceNo}` },
                { billId: invoiceNo.replace(/^HWM-/, '') },
              ],
            },
            orderBy: { id: 'desc' },
          });
        }
      }

      const salesman = empData.employee;
      const rateVal = originalTx?.commissionPercent !== null && originalTx?.commissionPercent !== undefined
        ? Number(originalTx.commissionPercent)
        : 0;
      const returnAmount = empData.totalReturnAmount > 0 ? empData.totalReturnAmount : totalAmount;
      const returnCommission = Math.round(((returnAmount * rateVal) / 100) * 100) / 100;

      let origSaleAmt = originalTx ? Number(originalTx.saleAmount || originalTx.newAmount || 0) : 0;
      let origCommAmt = originalTx ? Number(originalTx.commissionAmount || originalTx.newCommission || 0) : 0;

      if (origSaleAmt === 0 && invoiceNo) {
        const dbSale = await prisma.sales.findFirst({
          where: {
            OR: [
              { billId: invoiceNo },
              { billId: `HWM-${invoiceNo}` },
              { billId: invoiceNo.replace(/^HWM-/, '') },
            ]
          }
        });
        if (dbSale && Number(dbSale.netAmount) > 0) {
          origSaleAmt = Number(dbSale.netAmount);
          origCommAmt = Math.round(((origSaleAmt * rateVal) / 100) * 100) / 100;
        }
      }

      const diffAmt = origSaleAmt > 0 ? Math.round((origSaleAmt - returnAmount) * 100) / 100 : null;
      const commDiff = origSaleAmt > 0 ? Math.round((origCommAmt - returnCommission) * 100) / 100 : null;

      const existingCnTx = await prisma.commissionTransaction.findFirst({
        where: { billId: creditNoteNo, employeeId: empId },
      });

      const cnNotes = `HopKid Credit Note ${creditNoteNo} (CN Amount: ₹${returnAmount}, Original Bill: ₹${origSaleAmt}${diffAmt !== null ? `, Diff: ${diffAmt >= 0 ? '+' : ''}₹${diffAmt}` : ''})`;

      if (existingCnTx) {
        await prisma.commissionTransaction.update({
          where: { id: existingCnTx.id },
          data: {
            saleAmount: returnAmount,
            commissionAmount: returnCommission,
            commissionPercent: rateVal,
            oldAmount: origSaleAmt,
            newAmount: returnAmount,
            oldCommission: origCommAmt,
            newCommission: returnCommission,
            commissionDifference: commDiff,
            eventType: 'CREDIT_NOTE_CREATED',
            notes: cnNotes,
            updatedAt: new Date(),
          },
        });
      } else {
        await prisma.commissionTransaction.create({
          data: {
            employeeId: empId,
            storeId: salesman.storeId || null,
            saleAmount: returnAmount,
            commissionType: 'PERCENTAGE',
            commissionPercent: rateVal,
            commissionAmount: returnCommission,
            oldAmount: origSaleAmt,
            newAmount: returnAmount,
            oldCommission: origCommAmt,
            newCommission: returnCommission,
            commissionDifference: commDiff,
            eventType: 'CREDIT_NOTE_CREATED',
            billId: creditNoteNo,
            invoiceNumber: invoiceNo || creditNoteNo,
            status: 'PENDING',
            notes: cnNotes,
          },
        });
      }
    } catch (cnTxErr: any) {
      console.error('[CreditNote CommissionTransaction] ❌ Error:', cnTxErr?.message);
    }
  }

  // Recalculate monthly commission for affected employees
  const cnDate = new Date(creditNote.creditDate || creditNote.date || new Date());
  const month = `${cnDate.getFullYear()}-${String(cnDate.getMonth() + 1).padStart(2, '0')}`;

  for (const [empId] of employeeCommissionMap.entries()) {
    const calculation = await CommissionService.calculateMonthlyCommission(empId, month);
    await CommissionService.upsertMonthlyCommission(empId, month, calculation);
  }

  await broadcastCommissionEvent(firstEmpId || 0, {
    eventType: 'CREDIT_NOTE_CREATED',
    creditNoteNo,
    amount: totalAmount
  });
}

// ═══════════════════════════════════════════════════════════════════════════════
// 4️⃣ CREDIT NOTE UPDATED PROCESSOR
// ═══════════════════════════════════════════════════════════════════════════════

export async function processCreditNoteUpdated(payload: any, eventId?: string | null): Promise<void> {
  const data = payload.data || payload;
  const creditNote = data.creditNote || payload.creditNote || data;
  const creditNoteNo = String(creditNote?.creditNoteNo || creditNote?.CNNo || creditNote?.number || '');

  if (!creditNote || !creditNoteNo) {
    throw new Error('Invalid payload: missing creditNoteNo');
  }

  const creditNoteRecord = await prisma.creditNote.findUnique({
    where: { creditNoteNo: creditNoteNo },
    include: { lineItems: true }
  });

  if (!creditNoteRecord) {
    console.warn('[CreditNote Update] ⚠️ Credit note not found, processing as created...');
    await processCreditNoteCreated(payload, eventId);
    return;
  }

  const newStatus = creditNote.status?.toUpperCase() || 'ACTIVE';
  let ourStatus = 'ACTIVE';
  if (newStatus === 'CANCELLED' || newStatus === 'VOID' || newStatus === 'INACTIVE') {
    ourStatus = 'CANCELLED';
  }

  await prisma.creditNote.update({
    where: { id: creditNoteRecord.id },
    data: {
      status: ourStatus,
      updatedAt: new Date()
    }
  });

  const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const empIds = new Set<number>();
  for (const item of creditNoteRecord.lineItems) {
    if (item.employeeId) empIds.add(item.employeeId);
  }

  for (const empId of empIds) {
    const calculation = await CommissionService.calculateMonthlyCommission(empId, month);
    await CommissionService.upsertMonthlyCommission(empId, month, calculation);
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 5️⃣ SALES EXCHANGE CREATED PROCESSOR
// ═══════════════════════════════════════════════════════════════════════════════

export async function processSalesExchangeCreated(payload: any, eventId?: string | null): Promise<void> {
  const data = payload.data || payload;
  const exchange = data.salesExchange || payload.salesExchange || data;
  const rawLineItems =
    data.lineItems ||
    exchange.lineItems ||
    payload.lineItems ||
    data.SalesExchangeProductList ||
    exchange.SalesExchangeProductList ||
    payload.SalesExchangeProductList ||
    data.products ||
    exchange.products ||
    payload.products ||
    data.items ||
    payload.items ||
    [];
  const lineItems = Array.isArray(rawLineItems) ? rawLineItems : [];

  if (!exchange) {
    throw new Error('Invalid payload: missing salesExchange data');
  }

  const exchangeNo = String(exchange.exchangeNo || exchange.exchangeInvoiceNo || exchange.number || `EX-${Date.now()}`);
  const originalInvoiceNo = String(
    exchange.originalInvoiceNo ||
    exchange.originalInvoiceNumber ||
    exchange.originalBillId ||
    exchange.originalInvoiceId ||
    exchange.refInvoiceNo ||
    exchange.refInvoiceNumber ||
    exchange.salesID ||
    exchange.SalesID ||
    exchange.parentInvoiceId ||
    exchange.parentInvoiceNo ||
    exchange.relatedInvoiceId ||
    exchange.relatedInvoiceNo ||
    payload.salesID ||
    payload.SalesID ||
    payload.originalInvoiceNo ||
    payload.originalInvoiceNumber ||
    exchange.billId ||
    ''
  );
  const newInvoiceNo = String(exchange.newInvoiceNo || exchange.newInvoiceNumber || exchange.exchangeInvoiceNo || exchange.invoiceNo || exchange.invoiceNumber || `INV-EX-${Date.now()}`);

  let originalSale: any = null;
  if (originalInvoiceNo) {
    originalSale = await prisma.sales.findFirst({
      where: {
        OR: [
          { billId: originalInvoiceNo },
          { billId: `HWM-${originalInvoiceNo}` },
          { billId: originalInvoiceNo.replace(/^HWM-/i, '') },
          { billId: { contains: originalInvoiceNo } },
        ]
      }
    });

    if (!originalSale) {
      const origTx = await prisma.commissionTransaction.findFirst({
        where: {
          OR: [
            { billId: originalInvoiceNo },
            { invoiceNumber: originalInvoiceNo },
            { billId: `HWM-${originalInvoiceNo}` },
            { invoiceNumber: `HWM-${originalInvoiceNo}` },
            { billId: originalInvoiceNo.replace(/^HWM-/i, '') },
            { invoiceNumber: originalInvoiceNo.replace(/^HWM-/i, '') },
          ]
        }
      });
      if (origTx) {
        originalSale = {
          id: `tx-${origTx.id}`,
          billId: origTx.billId || origTx.invoiceNumber,
          netAmount: origTx.saleAmount,
          employeeId: origTx.employeeId,
        };
      }
    }

    if (!originalSale) {
      try {
        const fetched = await fetchHopkidInvoiceDetails(originalInvoiceNo);
        if (fetched) {
          const fMeta = extractWebhookMeta(fetched.data || fetched);
          if (fMeta.amount > 0) {
            originalSale = {
              id: originalInvoiceNo,
              billId: fMeta.invoiceNumber || originalInvoiceNo,
              netAmount: fMeta.amount,
              employeeId: null,
            };
          }
        }
      } catch (_) {}
    }
  }

  let totalNewSales = 0;
  let totalOldSales = 0;
  let totalNewCommission = 0;
  let totalOldCommission = 0;

  const newSaleIds: string[] = [];
  const affectedEmployeeIds = new Set<number>();
  let primaryNewEmployeeId: number | null = null;
  const exchangeEmployeeMap = new Map<string, any>();

  for (let i = 0; i < lineItems.length; i++) {
    const lineItem = lineItems[i];
    try {
      const isOld = parseIsOld(lineItem);
      let employee = await resolveEmployeeForExchangeItem(lineItem, originalSale?.employeeId || null);
      // A returned item's commission is reversed from the salesperson of the original sale;
      // a new item's commission goes in full to the salesperson who sold it in this exchange.
      if (isOld && originalSale?.employeeId && (!employee || employee.id !== originalSale.employeeId)) {
        const origEmp = await prisma.employee.findUnique({ where: { id: Number(originalSale.employeeId) } }).catch(() => null);
        if (origEmp) employee = origEmp;
      }
      if (!employee) continue;

      if (!isOld && !primaryNewEmployeeId) primaryNewEmployeeId = employee.id;
      affectedEmployeeIds.add(employee.id);
      const rawAmount = Number(lineItem.productNetAmount || lineItem.netAmount || lineItem.amount || lineItem.Total || lineItem.price || 0);
      if (isNaN(rawAmount) || rawAmount <= 0) continue;

      const itemMeta = extractProductLineMeta(lineItem);
      const rate = itemMeta.directCommissionRate !== null
        ? itemMeta.directCommissionRate
        : (employee.commissionPercentage !== null && employee.commissionPercentage !== undefined ? Number(employee.commissionPercentage) : 0);
      const baseComm = itemMeta.directCommissionAmount !== null
        ? itemMeta.directCommissionAmount
        : ((rawAmount * rate) / 100);

      // Existing Sales Exchange Rule:
      // IsOld = 1 (Returned item from original bill)
      // IsOld = 0 (New sold item)
      const effectiveSaleAmount = isOld ? -Math.abs(rawAmount) : Math.abs(rawAmount);
      const effectiveCommission = isOld ? -Math.abs(baseComm) : Math.abs(baseComm);

      console.log(`[Sales Exchange]\nIsOld: ${isOld ? '1' : '0'}\nCommission: ₹${Math.abs(baseComm)}\nDirection: ${isOld ? 'MINUS' : 'ADD'}`);

      if (isOld) {
        totalOldSales += Math.abs(rawAmount);
        totalOldCommission += Math.abs(baseComm);
      } else {
        totalNewSales += Math.abs(rawAmount);
        totalNewCommission += Math.abs(baseComm);
      }

      const uniqueBillId = `${newInvoiceNo}-${lineItem.productID || lineItem.productId || i + 1}-${isOld ? 'RET' : 'NEW'}`;

      const existingExSale = await prisma.sales.findFirst({
        where: { billId: uniqueBillId, employeeId: employee.id }
      });

      let saleRecord: any;
      if (existingExSale) {
        saleRecord = await prisma.sales.update({
          where: { id: existingExSale.id },
          data: {
            netAmount: effectiveSaleAmount,
            saleDate: new Date(exchange.exchangeDate || exchange.date || new Date()),
            description: `Exchange ${isOld ? 'Return Item (IsOld: 1)' : 'New Item (IsOld: 0)'}: ${lineItem.productName || lineItem.name || 'Product'} (EX: ${exchangeNo})`,
            updatedAt: new Date(),
          },
        });
      } else {
        saleRecord = await prisma.sales.create({
          data: {
            employeeId: employee.id,
            netAmount: effectiveSaleAmount,
            billId: uniqueBillId,
            saleDate: new Date(exchange.exchangeDate || exchange.date || new Date()),
            description: `Exchange ${isOld ? 'Return Item (IsOld: 1)' : 'New Item (IsOld: 0)'}: ${lineItem.productName || lineItem.name || 'Product'} (EX: ${exchangeNo})`,
            source: 'HOPKID',
            status: 'ACTIVE',
          },
        });
      }

      const key = `${employee.id}_${isOld ? 'RET' : 'NEW'}`;
      if (!exchangeEmployeeMap.has(key)) {
        exchangeEmployeeMap.set(key, {
          employee: employee,
          isOld: isOld,
          totalSaleAmount: 0,
          totalCommissionAmount: 0,
          rate: rate,
        });
      }
      const group = exchangeEmployeeMap.get(key);
      group.totalSaleAmount += effectiveSaleAmount;
      group.totalCommissionAmount += effectiveCommission;

      newSaleIds.push(saleRecord.id.toString());
    } catch (itemError: any) {
      console.error(`[Exchange LineItem ${i + 1}] ❌ Error:`, itemError.message);
      continue;
    }
  }

  // Resolve true Previous Bill Amount and New Bill Amount
  const origAmountVal =
    Number(exchange.originalAmount || exchange.oldAmount || exchange.returnAmount || exchange.totalReturn || 0) > 0
      ? Number(exchange.originalAmount || exchange.oldAmount || exchange.returnAmount || exchange.totalReturn)
      : (totalOldSales > 0 ? totalOldSales : Number(originalSale?.netAmount || 0));

  const newAmountVal =
    Number(exchange.newAmount || exchange.newSaleAmount || exchange.totalAmount || exchange.totalNewSales || 0) > 0
      ? Number(exchange.newAmount || exchange.newSaleAmount || exchange.totalAmount || exchange.totalNewSales)
      : (totalNewSales > 0 ? totalNewSales : Number(exchange.amount || 0));

  // The webhook's netAmount (new - returned) is authoritative; do not recompute it.
  const webhookNet = exchange.netAmount !== null && exchange.netAmount !== undefined && exchange.netAmount !== '' ? Number(exchange.netAmount) : NaN;
  const diffAmountVal = Number.isFinite(webhookNet)
    ? Math.round(-webhookNet * 100) / 100
    : Math.round((origAmountVal - newAmountVal) * 100) / 100; // OLD - NEW
  const diffCommVal = Math.round((totalOldCommission - totalNewCommission) * 100) / 100; // OLD - NEW

  // Update/create aggregated CommissionTransactions per (Employee + isOld)
  const txnExDate = new Date(exchange.exchangeDate || exchange.date || new Date());
  for (const group of exchangeEmployeeMap.values()) {
    const exchangeBillId = `${newInvoiceNo}-${group.isOld ? 'RET' : 'NEW'}`;
    const roundedAmount = Number(group.totalSaleAmount.toFixed(2));
    const roundedCommission = Number(group.totalCommissionAmount.toFixed(2));

    const exOldAmount = origAmountVal;
    const exNewAmount = newAmountVal;
    const exOldComm = totalOldCommission;
    const exNewComm = totalNewCommission;
    const exDiffAmt = diffAmountVal;
    const exCommDiff = diffCommVal;

    const existingExTx = await prisma.commissionTransaction.findFirst({
      where: { billId: exchangeBillId, employeeId: group.employee.id }
    });

    if (existingExTx) {
      await prisma.commissionTransaction.update({
        where: { id: existingExTx.id },
        data: {
          saleAmount: roundedAmount,
          commissionAmount: roundedCommission,
          commissionPercent: group.rate,
          oldAmount: exOldAmount,
          newAmount: exNewAmount,
          oldCommission: exOldComm,
          newCommission: exNewComm,
          commissionDifference: exCommDiff,
          eventType: 'SALES_EXCHANGE',
          createdAt: txnExDate,
          updatedAt: new Date(),
        },
      });
    } else {
      await prisma.commissionTransaction.create({
        data: {
          employeeId: group.employee.id,
          storeId: group.employee.storeId || null,
          saleAmount: roundedAmount,
          commissionType: 'PERCENTAGE',
          commissionPercent: group.rate,
          commissionAmount: roundedCommission,
          oldAmount: exOldAmount,
          newAmount: exNewAmount,
          oldCommission: exOldComm,
          newCommission: exNewComm,
          commissionDifference: exCommDiff,
          eventType: 'SALES_EXCHANGE',
          billId: exchangeBillId,
          invoiceNumber: exchangeBillId,
          status: 'APPROVED',
          createdAt: txnExDate,
          notes: `Sales Exchange ${group.isOld ? 'Return/Old Item (IsOld: 1)' : 'New Sale (IsOld: 0)'} (EX: ${exchangeNo}) (Old Bill: ₹${origAmountVal}, New Bill: ₹${newAmountVal}, Difference: ${diffAmountVal >= 0 ? '+' : ''}₹${diffAmountVal})`,
        },
      });
    }
  }

  if (!primaryNewEmployeeId) {
    primaryNewEmployeeId = originalSale?.employeeId || 1;
  }

  await prisma.salesExchange.upsert({
    where: { exchangeNo: exchangeNo },
    update: {
      originalInvoiceNo: originalInvoiceNo,
      newInvoiceNo: newInvoiceNo,
      exchangeDate: new Date(exchange.exchangeDate || exchange.date || new Date()),
      originalSaleId: originalSale?.id ? String(originalSale.id) : null,
      newSaleId: newSaleIds.join(','),
      employeeId: primaryNewEmployeeId || 1,
      originalAmount: origAmountVal,
      newAmount: newAmountVal,
      amountDifference: diffAmountVal,
      originalCommission: totalOldCommission,
      newCommission: totalNewCommission,
      commissionDifference: diffCommVal,
      reason: exchange.reason || 'Sales Exchange',
      status: 'ACTIVE',
      updatedAt: new Date(),
    },
    create: {
      exchangeNo: exchangeNo,
      originalInvoiceNo: originalInvoiceNo,
      newInvoiceNo: newInvoiceNo,
      exchangeDate: new Date(exchange.exchangeDate || exchange.date || new Date()),
      originalSaleId: originalSale?.id ? String(originalSale.id) : null,
      newSaleId: newSaleIds.join(','),
      employeeId: primaryNewEmployeeId || 1,
      originalAmount: origAmountVal,
      newAmount: newAmountVal,
      amountDifference: diffAmountVal,
      originalCommission: totalOldCommission,
      newCommission: totalNewCommission,
      commissionDifference: diffCommVal,
      reason: exchange.reason || 'Sales Exchange',
      status: 'ACTIVE'
    }
  });

  // Debug logging for every Invoice Exchange
  console.log(`[Invoice Exchange Debug]
currentExchangeInvoiceId: ${exchangeNo}
currentExchangeInvoiceNo: ${newInvoiceNo}
previousInvoiceId: ${originalSale?.id || originalInvoiceNo || 'N/A'}
previousInvoiceNo: ${originalInvoiceNo || originalSale?.billId || 'N/A'}
previousBillAmount: ${origAmountVal}
newBillAmount: ${newAmountVal}
differenceAmount: ${diffAmountVal}`);

  const exDate = new Date(exchange.exchangeDate || exchange.date || new Date());
  const month = `${exDate.getFullYear()}-${String(exDate.getMonth() + 1).padStart(2, '0')}`;

  if (originalSale?.employeeId) {
    affectedEmployeeIds.add(originalSale.employeeId);
  }

  for (const empId of affectedEmployeeIds) {
    try {
      const calculation = await CommissionService.calculateMonthlyCommission(empId, month);
      await CommissionService.upsertMonthlyCommission(empId, month, calculation);
    } catch (commErr: any) {
      console.error(`[Commission] ⚠️ Failed recalculating commission for employee #${empId}:`, commErr.message);
    }
  }

  for (const empId of affectedEmployeeIds) {
    await broadcastCommissionEvent(empId, {
      eventType: 'SALES_EXCHANGE_CREATED',
      exchangeNo,
      amount: Number(exchange.totalAmount || totalNewSales)
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// 6️⃣ SALES EXCHANGE UPDATED PROCESSOR
// ═══════════════════════════════════════════════════════════════════════════════

export async function processSalesExchangeUpdated(payload: any, eventId?: string | null): Promise<void> {
  console.log(`[Sales Exchange Updated] Processing Sales Exchange update for eventId: ${eventId || 'N/A'}`);
  await processSalesExchangeCreated(payload, eventId);
}

// Backward compatibility alias for legacy callers
export const processHopkidSales = processInvoiceCreated;

// ═══════════════════════════════════════════════════════════════════════════════
// UNIFIED WEBHOOK EXECUTION PIPELINE (Idempotency + Single Log + Execution)
// ═══════════════════════════════════════════════════════════════════════════════

async function executeWebhookPipeline(
  req: Request,
  res: Response,
  canonicalEventType: string,
  processor: (payload: any, eventId?: string | null) => Promise<void>
): Promise<void> {
  const payload = req.body;
  const meta = extractWebhookMeta(payload);
  const normalizedType = normalizeEventType(canonicalEventType, 'INVOICE_CREATED', payload);
  const billId = meta.billId || meta.invoiceNumber || null;
  const amount = meta.amount || null;

  console.log(`\n╔════════════════════════════════════════════════════════════╗`);
  console.log(`║ [WEBHOOK INGRESS] Event: ${normalizedType.padEnd(33)} ║`);
  console.log(`╚════════════════════════════════════════════════════════════╝`);

  if (normalizedType.startsWith('EMPLOYEE_')) {
    const payloadRecord = payload && typeof payload === 'object' && !Array.isArray(payload)
      ? payload as Record<string, unknown>
      : null;
    const dataRecord = payloadRecord?.data && typeof payloadRecord.data === 'object' && !Array.isArray(payloadRecord.data)
      ? payloadRecord.data as Record<string, unknown>
      : null;
    console.info('[Employee Webhook Diagnostic] Received', {
      receivedAt: new Date().toISOString(),
      method: req.method,
      url: `${req.baseUrl}${req.path}`,
      headerNames: Object.keys(req.headers).sort(),
      safeHeaders: {
        contentType: req.get('content-type')?.slice(0, 100) ?? null,
        contentLength: req.get('content-length')?.slice(0, 32) ?? null,
      },
      eventType: payloadRecord?.eventType ?? normalizedType,
      testMarkerPresent: payloadRecord?.test === true || payloadRecord?.isTest === true || payloadRecord?.ping === true,
      dataObjectPresent: Boolean(dataRecord),
      dataObjectEmpty: dataRecord ? Object.keys(dataRecord).length === 0 : null,
      payloadShape: describeWebhookShape(payload),
    });
  }

  // Handle empty or test verification payload from HopKid test delivery button
  if (!payload || (typeof payload === 'object' && Object.keys(payload).length === 0) || payload.test === true || payload.isTest === true || payload.ping === true) {
    console.log(`[Webhook Ingress] ℹ️ Test delivery / verification ping received for ${normalizedType}. Responding HTTP 200 OK.`);
    res.status(200).json({
      success: true,
      status: 'ACTIVE',
      message: `HopKid ${canonicalEventType} test delivery received successfully.`,
      eventType: canonicalEventType,
      timestamp: new Date().toISOString(),
    });
    return;
  }

  await storeWebhookData(payload);

  let logEntry: any = null;

  try {
    // STEP 1: IDEMPOTENCY CHECK
    const idempotency = await checkWebhookIdempotency(payload, normalizedType);
    const resolvedEventId = idempotency.eventId || (meta.eventId ? String(meta.eventId) : null);
    console.log(`[WEBHOOK_RECEIVED] eventId: ${resolvedEventId || 'N/A'} | topic: ${payload?.topic || normalizedType} | invoiceId: ${meta.invoice?.invoiceId || meta.billId || 'N/A'} | invoiceNo: ${meta.invoiceNumber || 'N/A'}`);
    console.log(`[Webhook Idempotency]\nEventId: ${resolvedEventId || 'N/A'}\nDuplicate: ${idempotency.isDuplicate ? 'YES' : 'NO'}`);

    if (idempotency.isDuplicate) {
      console.log(`[Webhook Idempotency] ℹ️ Duplicate event safely ignored (Key: ${idempotency.dedupKey})`);
      res.status(200).json({
        success: true,
        message: 'Webhook already processed',
        duplicate: true,
        dedupKey: idempotency.dedupKey,
      });
      return;
    }

    // STEP 2: CREATE SINGLE PROCESSING LOG ENTRY
    let resolvedLogEmpId: number | null = null;
    if (meta.employeeIdentifier) {
      resolvedLogEmpId = await resolveEmployeeId(meta.employeeIdentifier).catch(() => null);
    }
    if (!resolvedLogEmpId && meta.firstItem?.employeeCode) {
      resolvedLogEmpId = await resolveEmployeeId(meta.firstItem.employeeCode).catch(() => null);
    }
    if (!resolvedLogEmpId && meta.firstItem?.employeePhoneNo) {
      resolvedLogEmpId = await resolveEmployeeId(meta.firstItem.employeePhoneNo).catch(() => null);
    }

    try {
      if (idempotency.retryLogId) {
        // Atomically reclaim a failed delivery or a long-abandoned PROCESSING
        // row. processedAt acts as the claim timestamp while it is running, so
        // concurrent provider retries receive a duplicate response.
        const claimed = await prisma.webhookLog.updateMany({
          where: {
            id: idempotency.retryLogId,
            OR: [
              { status: 'FAILED' },
              {
                status: 'PROCESSING',
                processedAt: null,
                createdAt: { lt: new Date(Date.now() - 15 * 60 * 1000) },
              },
            ],
          },
          data: {
            status: 'PROCESSING',
            processedAt: new Date(),
            errorMessage: null,
            payload: normalizedType.startsWith('EMPLOYEE_') ? JSON.stringify({ redacted: true, eventType: normalizedType }) : (typeof payload === 'string' ? payload : JSON.stringify(payload)),
            eventType: normalizedType,
            billId: billId ? String(billId) : null,
            amount: amount !== null ? Number(amount) : null,
            employeeId: resolvedLogEmpId,
          },
        });
        if (!claimed.count) {
          res.status(200).json({ success: true, message: 'Webhook already processing or processed', duplicate: true, dedupKey: idempotency.dedupKey });
          return;
        }
        logEntry = { id: idempotency.retryLogId };
      } else {
        logEntry = await prisma.webhookLog.create({
          data: {
            eventId: resolvedEventId,
            eventType: normalizedType,
            status: 'PROCESSING',
            payload: normalizedType.startsWith('EMPLOYEE_') ? JSON.stringify({ redacted: true, eventType: normalizedType }) : (typeof payload === 'string' ? payload : JSON.stringify(payload)),
            billId: billId ? String(billId) : null,
            amount: amount !== null ? Number(amount) : null,
            employeeId: resolvedLogEmpId,
          },
        });
      }
    } catch (logErr) {
      console.warn('[WebhookLog] Concurrent duplicate detected during insert:', logErr);
      res.status(200).json({
        success: true,
        message: 'Webhook already processed',
        duplicate: true,
        dedupKey: idempotency.dedupKey,
      });
      return;
    }

    // STEP 3: EXECUTE PROCESSOR
    await processor(payload, resolvedEventId);

    // STEP 4: UPDATE WEBHOOK LOG TO SUCCESS
    let deliveryCompleted = false;
    if (logEntry) {
      if (!resolvedLogEmpId && billId) {
        const createdTx = await prisma.commissionTransaction.findFirst({
          where: { OR: [{ billId: String(billId) }, { invoiceNumber: String(billId) }] },
          select: { employeeId: true },
        }).catch(() => null);
        if (createdTx?.employeeId) {
          resolvedLogEmpId = createdTx.employeeId;
        }
      }

      const completedLog = await prisma.webhookLog.update({
        where: { id: logEntry.id },
        data: {
          status: 'SUCCESS',
          errorMessage: null,
          processedAt: new Date(),
          ...(resolvedLogEmpId ? { employeeId: resolvedLogEmpId } : {}),
        },
      }).catch(() => null);
      deliveryCompleted = completedLog?.status === 'SUCCESS';
    }

    // Processors emit while this log is still PROCESSING. Notify again only
    // after delivery completion is persisted so clients can fetch the final state.
    if (logEntry && ['INVOICE_CREATED','INVOICE_UPDATED'].includes(normalizedType)) {
      if (deliveryCompleted) {
        const aliases = [...new Set([billId, meta.invoiceNumber].filter(Boolean).map(String))];
        const recipients = new Set<number>(resolvedLogEmpId ? [resolvedLogEmpId] : []);
        if (aliases.length && (meta.storeId || resolvedLogEmpId)) {
          const transactions = await prisma.commissionTransaction.findMany({where:{
            ...(meta.storeId ? {storeId:meta.storeId} : {employeeId:resolvedLogEmpId!}),
            OR:[{billId:{in:aliases}},{invoiceNumber:{in:aliases}}],
          },select:{employeeId:true}}).catch(() => []);
          transactions.forEach(transaction => recipients.add(transaction.employeeId));
        }
        for (const employeeId of recipients) await broadcastCommissionEvent(employeeId, {
          type:'WEBHOOK_PROCESSED',eventType:normalizedType,billId,
          deliveryStatus:'SUCCESS',externalEventId:logEntry.id,
        });
      }
    }

    res.status(200).json({
      success: true,
      message: 'Webhook processed successfully',
      duplicate: false,
    });
    if (normalizedType.startsWith('EMPLOYEE_')) {
      console.info('[Employee Webhook Diagnostic] Completed', {
        completedAt: new Date().toISOString(),
        eventType: normalizedType,
        result: 'SUCCESS',
        statusCode: 200,
        duplicate: false,
      });
    }
  } catch (err: any) {
    const employeeEvent = normalizedType.startsWith('EMPLOYEE_');
    const safeErrorCode = typeof err.code === 'string' ? err.code.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) : undefined;
    const errorDetails = employeeEvent
      ? `${typeof err.name === 'string' ? err.name.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) : 'Error'}${safeErrorCode ? `:${safeErrorCode}` : ''}`
      : `[${err.name || 'Error'}] ${err.message}${err.code ? ` (Code: ${err.code})` : ''}${err.stack ? `\nStack:\n${err.stack}` : ''}`;
    console.error(`[Webhook Handler] ❌ Error processing ${normalizedType}:\n${errorDetails}`);
    if (normalizedType.startsWith('EMPLOYEE_')) {
      console.error('[Employee Webhook Diagnostic] Failed', {
        failedAt: new Date().toISOString(),
        eventType: normalizedType,
        result: 'FAILED',
        statusCode: 500,
          errorName: typeof err.name === 'string' ? err.name.replace(/[^a-zA-Z0-9_]/g, '').slice(0, 40) : 'Error',
          errorCode: safeErrorCode || null,
        errorMessage: employeeEvent ? errorDetails : (err.message || 'Unknown webhook processing error'),
      });
    }

    const resolvedEventId = meta.eventId ? String(meta.eventId) : null;
    if (logEntry?.id) {
      await prisma.webhookLog.update({
        where: { id: logEntry.id },
        data: {
          status: 'FAILED',
          errorMessage: errorDetails,
          processedAt: new Date(),
          ...(employeeEvent ? { payload: JSON.stringify({ redacted: true, eventType: normalizedType }) } : {}),
        },
      }).catch(() => {});
    } else if (resolvedEventId) {
      await prisma.webhookLog.updateMany({
        where: { eventId: resolvedEventId },
        data: {
          status: 'FAILED',
          errorMessage: errorDetails,
          processedAt: new Date(),
          ...(employeeEvent ? { payload: JSON.stringify({ redacted: true, eventType: normalizedType }) } : {}),
        }
      }).catch(() => {});
    }

    res.status(500).json({
      success: false,
      message: 'Failed to process webhook.',
      error: employeeEvent ? 'PROCESSING_FAILED' : err.message,
      code: employeeEvent ? safeErrorCode : (err.code || undefined),
    });
  }
}

// ═══════════════════════════════════════════════════════════════════════════════
// ROUTE CONTROLLER HANDLERS (EXACTLY ONE HANDLER PER EVENT)
// ═══════════════════════════════════════════════════════════════════════════════

export async function handleInvoiceCreated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'INVOICE_CREATED', processInvoiceCreated);
}

export async function handleInvoiceUpdated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'INVOICE_UPDATED', processInvoiceUpdated);
}

export async function handleCreditNoteCreated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'CREDIT_NOTE_CREATED', processCreditNoteCreated);
}

export async function handleCreditNoteUpdated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'CREDIT_NOTE_UPDATED', processCreditNoteUpdated);
}

export async function handleSalesExchangeCreated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'SALES_EXCHANGE_CREATED', processSalesExchangeCreated);
}

export async function handleSalesExchangeUpdated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'SALES_EXCHANGE_UPDATED', processSalesExchangeUpdated);
}

export async function handleEmployeeCreated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'EMPLOYEE_CREATED', execEmployeeCreated);
}

export async function handleEmployeeUpdated(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'EMPLOYEE_UPDATED', execEmployeeUpdated);
}

export async function handleEmployeeDeleted(req: Request, res: Response): Promise<void> {
  await executeWebhookPipeline(req, res, 'EMPLOYEE_DELETED', execEmployeeDeleted);
}

/**
 * Unified / Ingress Router for single-webhook setups
 */
export async function handleUnifiedWebhook(req: Request, res: Response): Promise<void> {
  const payload = req.body;
  const meta = extractWebhookMeta(payload);
  const normalizedType = normalizeEventType(meta.eventType, 'INVOICE_CREATED', payload);

  switch (normalizedType) {
    case 'CREDIT_NOTE_CREATED':
      return handleCreditNoteCreated(req, res);
    case 'CREDIT_NOTE_UPDATED':
      return handleCreditNoteUpdated(req, res);
    case 'SALES_EXCHANGE_CREATED':
      return handleSalesExchangeCreated(req, res);
    case 'SALES_EXCHANGE_UPDATED':
      return handleSalesExchangeUpdated(req, res);
    case 'EMPLOYEE_CREATED':
      return handleEmployeeCreated(req, res);
    case 'EMPLOYEE_UPDATED':
      return handleEmployeeUpdated(req, res);
    case 'EMPLOYEE_DELETED':
      return handleEmployeeDeleted(req, res);
    case 'INVOICE_UPDATED':
      return handleInvoiceUpdated(req, res);
    case 'INVOICE_CREATED':
    default:
      return handleInvoiceCreated(req, res);
  }
}

// Backward compatibility alias
export const handleHopkidWebhook = handleUnifiedWebhook;

/**
 * GET Endpoint to view raw stored webhook logs
 */
export async function getHopkidLogs(req: Request, res: Response): Promise<void> {
  try {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 100;
    const logs = await prisma.hopkidWebhookLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json({ success: true, count: logs.length, data: logs });
  } catch (error: any) {
    res.status(500).json({ success: false, message: 'Failed to fetch webhook logs', error: error.message });
  }
}
