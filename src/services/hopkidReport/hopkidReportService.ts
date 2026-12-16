/**
 * HopKid Report Execution Service
 * Manages all 25 HopKid report endpoints, payload building, filter mapping,
 * pagination normalization, and error isolation.
 */

import { hopkidApiClient, HopKidReportError } from './hopkidApiClient';
import { hopkidFilterService } from './hopkidFilterService';
import { prisma } from '../../utils/db';

const SALESMAN_REPORT_KEYS = new Set<string>([
  'sales/item-register',
  'sales/brand-wise',
  'sales/returns',
  'sales/brand-wise-returns',
  'sales/employee-summary',
  'vasy/sales',
]);

export type ReportCategory = 'sales' | 'purchase' | 'stock' | 'stock-transfer' | 'vasy';

export interface ReportDefinition {
  key: string; // Internal route slug (e.g. 'sales/item-register')
  title: string;
  category: ReportCategory;
  endpoint: string; // HopKid API path relative to base URL
  method: 'GET' | 'POST';
  payloadType: 'standard' | 'special_json_branches' | 'query_params';
  supportedFilters: {
    dateRange?: boolean;
    branch?: boolean;
    toBranch?: boolean;
    brand?: boolean;
    category?: boolean;
    subcategory?: boolean;
    department?: boolean;
    supplier?: boolean;
    search?: boolean;
    pagination?: boolean;
    export?: boolean;
  };
  description?: string;
  /**
   * Which row fields (as HopKid actually returns them) carry the salesman,
   * quantity and amount. Used by clients for the Salesman Name column and the
   * Grand Total row, and by the backend to total un-paged GET reports.
   */
  reportColumns?: ReportColumnConfig;
}

export interface ReportColumnConfig {
  salesmanField?: string;
  quantityField?: string;
  amountField?: string;
  /** Row column -> HopKid `totals` key, where HopKid names them differently. */
  totalsKeyMap?: Record<string, string>;
}

// Verified against live HopKid responses (Reports/SalesandItemReport & co.):
// rows carry `employee`, `qty`, `netAmount`; `totals` carries
// { recordCount, qty, taxable, netAmount, profit, netProfit }.
const SALES_ITEM_COLUMNS: ReportColumnConfig = {
  salesmanField: 'employee',
  quantityField: 'qty',
  amountField: 'netAmount',
  totalsKeyMap: { taxableAmount: 'taxable' },
};

// Row fields that HopKid's `totals` leave out. Any commission amount column (for example
// `commission` or `commissionAmount`) gets summed over the full filtered result set (see
// sumFromFullResult). Commission rates and percentages are not amounts, so they are skipped.
const COMMISSION_AMOUNT_FIELD = /commission/i;
const NON_AMOUNT_FIELD = /(rate|percent|pct|%)/i;

export interface ReportRequestPayload {
  fromDate?: string;
  toDate?: string;
  branchIDs?: Array<string | number>;
  toBranchIDs?: Array<string | number>;
  brandIDs?: Array<string | number>;
  categoryIDs?: Array<string | number>;
  subCategoryIDs?: Array<string | number>;
  departmentIDs?: Array<string | number>;
  supplierID?: string | number;
  branchId?: string | number; // For GET reports
  supplierId?: string | number; // For GET reports
  searchTerm?: string;
  pageNumber?: number;
  pageSize?: number;
  isExport?: boolean;
}

export interface HopKidReportResult<T = any> {
  success: boolean;
  message: string;
  data: {
    items: T[];
    totalCount: number;
    pageNumber: number;
    pageSize: number;
    totals?: Record<string, any> | null;
  };
  isExport?: boolean;
}

// Registry of all 25 reports
export const REPORT_DEFINITIONS: Record<string, ReportDefinition> = {
  // ─── 5.1 Sales Reports (7) ──────────────────────────────────────────────────────────
  'sales/item-register': {
    key: 'sales/item-register',
    title: 'Sales & Item Register',
    category: 'sales',
    endpoint: 'Reports/SalesandItemReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Detailed item-level sales register with invoices, items, and tax breakdowns.',
    reportColumns: SALES_ITEM_COLUMNS,
  },
  'sales/brand-wise': {
    key: 'sales/brand-wise',
    title: 'Sales & Item Register - Brand Wise',
    category: 'sales',
    endpoint: 'Reports/BrandWiseSalesandItemReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, brand: true, search: true, pagination: true, export: true },
    description: 'Item sales register filtered by brand and branch.',
    reportColumns: SALES_ITEM_COLUMNS,
  },
  'sales/returns': {
    key: 'sales/returns',
    title: 'Sales & Return Item Register',
    category: 'sales',
    endpoint: 'Reports/SalesandItemReturnReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Register of sales returns and credit note items.',
    reportColumns: SALES_ITEM_COLUMNS,
  },
  'sales/brand-wise-returns': {
    key: 'sales/brand-wise-returns',
    title: 'Sales & Return Item Register - Brand Wise',
    category: 'sales',
    endpoint: 'Reports/BrandWiseSalesandItemReturnReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, brand: true, search: true, pagination: true, export: true },
    description: 'Sales return item register filtered by brand.',
    reportColumns: SALES_ITEM_COLUMNS,
  },
  'sales/daily-summary': {
    key: 'sales/daily-summary',
    title: 'Daily Sales Summary',
    category: 'sales',
    endpoint: 'Reports/GetDailySalesSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, search: true, pagination: true, export: true },
    description: 'Day-by-day sales summary totals.',
  },
  'sales/brand-summary': {
    key: 'sales/brand-summary',
    title: 'Sales Summary - Brand Wise',
    category: 'sales',
    endpoint: 'Reports/GetBrandWiseSalesSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, brand: true, search: true, pagination: true, export: true },
    description: 'Aggregated sales summary grouped by brand.',
    // Rows: { brand, branchName, qty, ..., totalAmount }; totals use the same keys.
    reportColumns: { quantityField: 'qty', amountField: 'totalAmount' },
  },
  'sales/employee-summary': {
    key: 'sales/employee-summary',
    title: 'Employee Sales Summary',
    category: 'sales',
    endpoint: 'Reports/GetEmployeeSalesSummary',
    method: 'GET',
    payloadType: 'query_params',
    // HopKid returns the full list un-paged; the backend pages and totals it.
    supportedFilters: { dateRange: true, branch: true, pagination: true },
    description: 'Sales summary grouped by employee.',
    // Rows: { employeeName, employeeCode, invoiceNo, grossAmount, finalAmount }.
    // grossAmount repeats on every line of an invoice, so it is not summed.
    reportColumns: { salesmanField: 'employeeName', amountField: 'finalAmount' },
  },

  // ─── 5.2 Purchase Reports (6) ───────────────────────────────────────────────────────
  'purchase/register': {
    key: 'purchase/register',
    title: 'Purchase Register (GST)',
    category: 'purchase',
    endpoint: 'PurchaseRegister/GetReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Purchase invoices with supplier, invoice no, taxable value, IGST, CGST, and SGST.',
  },
  'purchase/summary': {
    key: 'purchase/summary',
    title: 'Purchase Summary',
    category: 'purchase',
    endpoint: 'Reports/GetPurchaseSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Aggregated purchase summary.',
  },
  'purchase/summary-detailed': {
    key: 'purchase/summary-detailed',
    title: 'Purchase Summary - Detailed',
    category: 'purchase',
    endpoint: 'Reports/GetPurchaseSummaryDetail',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Detailed purchase register with item breakdowns.',
  },
  'purchase/return-summary': {
    key: 'purchase/return-summary',
    title: 'Purchase Return Summary',
    category: 'purchase',
    endpoint: 'Reports/GetPurchaseReturnSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Aggregated summary of purchase returns.',
  },
  'purchase/return-summary-detailed': {
    key: 'purchase/return-summary-detailed',
    title: 'Purchase Return Summary - Detailed',
    category: 'purchase',
    endpoint: 'Reports/GetPurchaseReturnSummaryDetail',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Detailed line-item records for purchase returns.',
  },
  'purchase/simple-summary': {
    key: 'purchase/simple-summary',
    title: 'Purchase Summary (Simple)',
    category: 'purchase',
    endpoint: 'Reports/GetPurchaseSummary',
    method: 'GET',
    payloadType: 'query_params',
    supportedFilters: { dateRange: true, branch: true, supplier: true },
    description: 'Simple purchase summary with branch and supplier filters.',
  },

  // ─── 5.3 Stock Reports (8) ──────────────────────────────────────────────────────────
  'stock/barcode-wise': {
    key: 'stock/barcode-wise',
    title: 'Stock Report (Barcode Wise, All Branches)',
    category: 'stock',
    endpoint: 'Reports/GetStockReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: {
      dateRange: true,
      department: true,
      brand: true,
      category: true,
      subcategory: true,
      search: true,
      pagination: true,
      export: true,
    },
    description: 'Barcode-wise stock inventory across all branches.',
  },
  'stock/branch-wise': {
    key: 'stock/branch-wise',
    title: 'Stock Report - Branch Wise',
    category: 'stock',
    endpoint: 'Reports/GetBranchStockReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: {
      dateRange: true,
      branch: true,
      department: true,
      brand: true,
      category: true,
      subcategory: true,
      search: true,
      pagination: true,
      export: true,
    },
    description: 'Branch-filtered stock inventory report.',
  },
  'stock/summary': {
    key: 'stock/summary',
    title: 'Stock Summary',
    category: 'stock',
    endpoint: 'Reports/StockSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'High-level stock summary by branch.',
  },
  'stock/summary-detailed': {
    key: 'stock/summary-detailed',
    title: 'Stock Summary - Detailed',
    category: 'stock',
    endpoint: 'Reports/StockSummaryDetailedReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Detailed stock summary with quantity and valuation.',
  },
  'stock/auto-replenishment': {
    key: 'stock/auto-replenishment',
    title: 'Auto Replenishment Summary',
    category: 'stock',
    endpoint: 'Reports/GetAutoReplenishmentSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, search: true, pagination: true, export: true },
    description: 'Stock levels vs reorder thresholds for auto replenishment.',
  },
  'stock/design-summary': {
    key: 'stock/design-summary',
    title: 'Design Summary (Purchased / Sold / Returned / In Stock)',
    category: 'stock',
    endpoint: 'DesignSummaryReport/GetReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: {
      dateRange: true,
      department: true,
      brand: true,
      category: true,
      subcategory: true,
      search: true,
      pagination: true,
      export: true,
    },
    description: 'Complete lifecycle summary per design number.',
  },
  'stock/inventory-detailed': {
    key: 'stock/inventory-detailed',
    title: 'Inventory Summary - Detailed',
    category: 'stock',
    endpoint: 'Reports/InventorySummaryDetailedReport',
    method: 'POST',
    payloadType: 'special_json_branches',
    supportedFilters: { branch: true },
    description: 'Current real-time stock snapshot. Uses JSON-encoded branch list.',
  },
  'stock/inter-branch': {
    key: 'stock/inter-branch',
    title: 'Inter Branch Stock',
    category: 'stock',
    endpoint: 'Reports/InterBranchStockReport',
    method: 'POST',
    payloadType: 'special_json_branches',
    supportedFilters: { branch: true },
    description: 'Stock comparison across branches for stock balancing.',
  },

  // ─── 5.4 Stock Transfer Reports (2) ─────────────────────────────────────────────────
  'stock-transfer/summary': {
    key: 'stock-transfer/summary',
    title: 'Stock Transfer Summary',
    category: 'stock-transfer',
    endpoint: 'Reports/GetStockTransferSummaryReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, toBranch: true, search: true, pagination: true, export: true },
    description: 'Summary of stock movements between sending and receiving branches.',
  },
  'stock-transfer/summary-detailed': {
    key: 'stock-transfer/summary-detailed',
    title: 'Stock Transfer Summary - Detailed',
    category: 'stock-transfer',
    endpoint: 'Reports/GetStockTransferSummaryDetail',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, branch: true, toBranch: true, search: true, pagination: true, export: true },
    description: 'Item-level detailed stock transfer register.',
  },

  // ─── 5.5 Vasy Reports (2) ───────────────────────────────────────────────────────────
  'vasy/sales': {
    key: 'vasy/sales',
    title: 'Vasy Sales',
    category: 'vasy',
    endpoint: 'Reports/VasySalesReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, search: true, pagination: true, export: true },
    description: 'Historical sales data migrated from old Vasy system.',
  },
  'vasy/purchase': {
    key: 'vasy/purchase',
    title: 'Vasy Purchase',
    category: 'vasy',
    endpoint: 'Reports/VasyPurchaseReport',
    method: 'POST',
    payloadType: 'standard',
    supportedFilters: { dateRange: true, search: true, pagination: true, export: true },
    description: 'Historical purchase data migrated from old Vasy system.',
  },
};

// Full-result sums (see sumFromFullResult): one export fetch serves every page of
// the same filter set for a few minutes instead of refetching on each page change.
const FULL_RESULT_PAGE_SIZE = 10000;
const FULL_SUM_CACHE_TTL_MS = 5 * 60 * 1000;
const FULL_SUM_CACHE_MAX = 50;
const fullSumCache = new Map<string, { expiresAt: number; totals: Record<string, number> }>();
const REPORT_CACHE_TTL_MS = 2 * 60 * 1000;
const REPORT_CACHE_MAX = 50;
const reportPageCache = new Map<string, { expiresAt: number; result: HopKidReportResult }>();

export class HopKidReportService {
  /**
   * Returns metadata for all supported reports or filtered by category.
   */
  public getReportList(category?: ReportCategory): ReportDefinition[] {
    const list = Object.values(REPORT_DEFINITIONS);
    if (!category) return list;
    return list.filter(r => r.category === category);
  }

  /**
   * Retrieves definition for a report key.
   */
  public getDefinition(reportKey: string): ReportDefinition {
    const def = REPORT_DEFINITIONS[reportKey];
    if (!def) {
      throw new HopKidReportError(`Unknown report identifier: '${reportKey}'`, 404, 'ERR_REPORT_NOT_FOUND');
    }
    return def;
  }

  /**
   * Executes any documented report by its identifier with full validation.
   */
  public async executeReport(
    reportKey: string,
    rawPayload: ReportRequestPayload = {}
  ): Promise<HopKidReportResult> {
    const def = this.getDefinition(reportKey);

    let result: HopKidReportResult;
    if (def.method === 'GET') {
      result = await this.executeGetReport(def, rawPayload);
    } else if (def.payloadType === 'special_json_branches') {
      result = await this.executeSpecialBranchReport(def, rawPayload);
    } else {
      result = await this.executeStandardPostReport(def, rawPayload);
    }

    if (SALESMAN_REPORT_KEYS.has(def.key) && result.data.items.length > 0) {
      result = {
        ...result,
        data: {
          ...result.data,
          items: await this.enrichSalesmanName(result.data.items),
        },
      };
    }

    return result;
  }

  /**
   * Helper to format a date to 'yyyy-MM-dd'
   */
  private formatDate(dateVal?: string): string {
    if (!dateVal || typeof dateVal !== 'string') {
      const now = new Date();
      return now.toISOString().split('T')[0];
    }
    const clean = dateVal.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) {
      return clean;
    }
    const parsed = new Date(clean);
    if (!isNaN(parsed.getTime())) {
      return parsed.toISOString().split('T')[0];
    }
    return clean;
  }

  /**
   * Executes standard POST report
   */
  private async executeStandardPostReport(
    def: ReportDefinition,
    rawPayload: ReportRequestPayload
  ): Promise<HopKidReportResult> {
    const body: Record<string, any> = {};

    // 1. Dates
    if (def.supportedFilters.dateRange) {
      body.fromDate = this.formatDate(rawPayload.fromDate);
      body.toDate = this.formatDate(rawPayload.toDate);
    }

    // 2. Branch IDs (resolve UUIDs)
    if (def.supportedFilters.branch) {
      body.branchIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.branchIDs, 'branch');
    }

    // 3. ToBranch IDs (Stock Transfer)
    if (def.supportedFilters.toBranch) {
      body.toBranchIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.toBranchIDs, 'branch');
    }

    // 4. Brand IDs
    if (def.supportedFilters.brand) {
      body.brandIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.brandIDs, 'brand');
    }

    // 5. Category IDs
    if (def.supportedFilters.category) {
      body.categoryIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.categoryIDs, 'category');
    }

    // 6. SubCategory IDs
    if (def.supportedFilters.subcategory) {
      body.subCategoryIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.subCategoryIDs, 'subcategory');
    }

    // 7. Department IDs
    if (def.supportedFilters.department) {
      body.departmentIDs = await hopkidFilterService.resolveToHopkidUuids(rawPayload.departmentIDs, 'department');
    }

    // 8. Search Term
    if (def.supportedFilters.search) {
      body.searchTerm = typeof rawPayload.searchTerm === 'string' ? rawPayload.searchTerm.trim() : '';
    }

    // 9. Pagination
    const isExport = Boolean(rawPayload.isExport);
    body.isExport = isExport;

    if (!isExport) {
      body.pageNumber = Math.max(1, Number(rawPayload.pageNumber) || 1);
      const reqPageSize = Number(rawPayload.pageSize) || 100;
      // Keep pageSize reasonable (100-500 recommended)
      body.pageSize = Math.min(Math.max(10, reqPageSize), 500);
    } else {
      body.pageNumber = 1;
      body.pageSize = 10000;
    }

    if (isExport && def.reportColumns) {
      // HopKid's export mode returns a bare array without `totals`. Ask HopKid
      // for its own totals with the same filters (paged mode, smallest page) so
      // the exported Grand Total is HopKid's figure, identical to the on-screen one.
      const [response, totalsResponse] = await Promise.all([
        hopkidApiClient.post(def.endpoint, body),
        hopkidApiClient
          .post(def.endpoint, { ...body, isExport: false, pageNumber: 1, pageSize: 10 })
          .catch(err => {
            console.warn(`[HopKidReportService] Totals lookup for export of '${def.key}' failed:`, err?.message);
            return null;
          }),
      ]);
      const result = this.normalizeResponse(response, isExport, body.pageNumber, body.pageSize);
      const totals = this.normalizeResponse(totalsResponse, false).data.totals;
      if (!result.data.totals && totals) {
        result.data.totals = totals;
        if (typeof totals.recordCount === 'number' && totals.recordCount !== result.data.items.length) {
          console.warn(
            `[HopKidReportService] Export of '${def.key}' returned ${result.data.items.length} rows but HopKid totals report ${totals.recordCount}.`
          );
        }
      }
      return result;
    }

    const cacheKey = !isExport ? `${def.key}:${JSON.stringify(body)}` : '';
    if (cacheKey) {
      const cached = reportPageCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.result;
      }
    }

    let response: any;
    const canFallbackSmallerPage = !isExport && body.pageSize > 25;
    try {
      response = await hopkidApiClient.post(
        def.endpoint,
        body,
        undefined,
        canFallbackSmallerPage ? 25000 : undefined
      );
    } catch (err: any) {
      // Only retry smaller when there is evidence the payload size is the problem
      // (timeout / 504 / 413). A plain upstream HTTP 500 or 502 is the server failing and
      // retrying the same request with a smaller page just doubles the load.
      const isRetryableGatewayError = err instanceof HopKidReportError && err.isPayloadSizeSuspect;

      if (!canFallbackSmallerPage || !isRetryableGatewayError) {
        throw err;
      }

      console.warn(
        `[HopKidReportService] '${def.key}' failed with ${err.statusCode} (${err.errorCode}) at pageSize=${body.pageSize}; retrying with pageSize=25`
      );
      body.pageSize = 25;
      response = await hopkidApiClient.post(def.endpoint, body, undefined, 25000);
    }

    const result = this.normalizeResponse(response, isExport, body.pageNumber, body.pageSize);

    // A paged response carries one page of rows, so row fields HopKid does not total
    // are summed over the full filtered set. Stock reports never carry sales commission.
    const sumFields = isExport || def.category === 'stock' ? [] : this.rowSumFields(result.data.items);
    if (sumFields.length > 0) {
      const fullSums = await this.sumFromFullResult(def, body, sumFields);
      if (fullSums) result.data.totals = { ...fullSums, ...(result.data.totals ?? {}) };
    }

    if (cacheKey) {
      if (reportPageCache.size >= REPORT_CACHE_MAX) {
        const oldest = reportPageCache.keys().next().value;
        if (oldest !== undefined) reportPageCache.delete(oldest);
      }
      reportPageCache.set(cacheKey, { expiresAt: Date.now() + REPORT_CACHE_TTL_MS, result });
    }
    return result;
  }

  /**
   * Sums `reportColumns.sumFromRows` over the full filtered result set, which a
   * paged HopKid response does not carry. Returns null (and logs) if HopKid fails,
   * so the report itself still loads without those totals.
   */
  private async sumFromFullResult(
    def: ReportDefinition,
    body: Record<string, any>,
    fields: string[]
  ): Promise<Record<string, number> | null> {
    const filters: Record<string, any> = { ...body };
    delete filters.pageNumber;
    delete filters.pageSize;
    delete filters.isExport;
    const cacheKey = `${def.key}:${fields.join(',')}:${JSON.stringify(filters)}`;

    const cached = fullSumCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.totals;

    try {
      const response = await hopkidApiClient.post(def.endpoint, {
        ...filters,
        isExport: true,
        pageNumber: 1,
        pageSize: FULL_RESULT_PAGE_SIZE,
      });
      const items: any[] = this.normalizeResponse(response, true, 1, FULL_RESULT_PAGE_SIZE).data.items;
      if (items.length >= FULL_RESULT_PAGE_SIZE) {
        console.warn(`[HopKidReportService] '${def.key}' hit the ${FULL_RESULT_PAGE_SIZE}-row cap; its sums may be incomplete.`);
      }

      const totals = this.rowSums(items, fields);

      if (fullSumCache.size >= FULL_SUM_CACHE_MAX) {
        const oldest = fullSumCache.keys().next().value;
        if (oldest !== undefined) fullSumCache.delete(oldest);
      }
      fullSumCache.set(cacheKey, { expiresAt: Date.now() + FULL_SUM_CACHE_TTL_MS, totals });
      return totals;
    } catch (err: any) {
      console.warn(`[HopKidReportService] Full-result sums for '${def.key}' failed:`, err?.message);
      return null;
    }
  }

  /**
   * Totals for a report whose complete filtered result set is in hand
   * (HopKid returned it un-paged). Sums only the configured row fields.
   */
  private computeTotals(items: any[], cols: ReportColumnConfig): Record<string, number> {
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const sum = (field: string) =>
      round2(items.reduce((acc, row) => {
        const n = Number(row?.[field]);
        return Number.isFinite(n) ? acc + n : acc;
      }, 0));

    const totals: Record<string, number> = { recordCount: items.length };
    if (cols.quantityField) totals[cols.quantityField] = sum(cols.quantityField);
    if (cols.amountField) totals[cols.amountField] = sum(cols.amountField);
    return { ...totals, ...this.rowSums(items, this.rowSumFields(items)) };
  }

  /** Commission amount fields that these rows carry with numeric values. */
  private rowSumFields(items: any[]): string[] {
    const isNumeric = (v: unknown) =>
      typeof v === 'number'
        ? Number.isFinite(v)
        : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v));
    const fields = new Set<string>();
    for (const row of items) {
      if (row === null || typeof row !== 'object') continue;
      for (const [key, value] of Object.entries(row)) {
        if (COMMISSION_AMOUNT_FIELD.test(key) && !NON_AMOUNT_FIELD.test(key) && isNumeric(value)) {
          fields.add(key);
        }
      }
    }
    return [...fields];
  }

  /** Sums of the given row fields over `items`, rounded to two decimals. */
  private rowSums(items: any[], fields: string[]): Record<string, number> {
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const totals: Record<string, number> = {};
    for (const field of fields) {
      totals[field] = round2(
        items.reduce((acc: number, row: any) => {
          const n = Number(row?.[field]);
          return Number.isFinite(n) ? acc + n : acc;
        }, 0)
      );
    }
    return totals;
  }

  /**
   * Executes special JSON string branch payload:
   * Used by Reports/InventorySummaryDetailedReport and Reports/InterBranchStockReport
   * Example payload: { "branchIDs": "[\"5f0bcdec-...\",\"db85cf3e-...\"]" }
   * or {} for all branches.
   */
  private async executeSpecialBranchReport(
    def: ReportDefinition,
    rawPayload: ReportRequestPayload
  ): Promise<HopKidReportResult> {
    const resolvedUuids = await hopkidFilterService.resolveToHopkidUuids(rawPayload.branchIDs, 'branch');

    let body: Record<string, any> = {};
    if (resolvedUuids.length > 0) {
      // Must be a stringified JSON array of UUIDs
      body = {
        branchIDs: JSON.stringify(resolvedUuids),
      };
    } else {
      // Empty object for all branches as per documentation
      body = {};
    }

    const response = await hopkidApiClient.post(def.endpoint, body);
    return this.normalizeResponse(response, false, 1, 500);
  }

  /**
   * Executes GET report with URL parameters
   * EmployeeSalesSummary: fromDate, toDate, branchId (optional)
   * PurchaseSummary: fromDate, toDate, branchId (optional), supplierId (optional)
   */
  private async executeGetReport(
    def: ReportDefinition,
    rawPayload: ReportRequestPayload
  ): Promise<HopKidReportResult> {
    const queryParams: Record<string, string> = {
      fromDate: this.formatDate(rawPayload.fromDate),
      toDate: this.formatDate(rawPayload.toDate),
    };

    // Single branchId if provided
    const rawBranch = rawPayload.branchId || (rawPayload.branchIDs && rawPayload.branchIDs[0]);
    if (rawBranch) {
      const resolved = await hopkidFilterService.resolveToHopkidUuids([rawBranch], 'branch');
      if (resolved.length > 0) {
        queryParams.branchId = resolved[0];
      }
    }

    // Single supplierId if provided
    const rawSupplier = rawPayload.supplierId || rawPayload.supplierID;
    if (rawSupplier) {
      const resolved = await hopkidFilterService.resolveToHopkidUuids([rawSupplier], 'supplier');
      if (resolved.length > 0) {
        queryParams.supplierId = resolved[0];
      }
    }

    const response = await hopkidApiClient.get(def.endpoint, queryParams);
    // Values may arrive as query-string text, so 'false' must not count as true.
    const isExport = rawPayload.isExport === true || String(rawPayload.isExport) === 'true';
    const result = this.normalizeResponse(response, isExport, 1, 100);

    if (!def.reportColumns) return result;

    // HopKid returns the whole filtered list here, so totals are computed over
    // all of it before any page is cut, which keeps them independent of paging.
    const allItems = result.data.items;
    if (!result.data.totals) {
      result.data.totals = this.computeTotals(allItems, def.reportColumns);
    }

    if (def.supportedFilters.pagination && !isExport) {
      const pageSize = Math.min(Math.max(10, Number(rawPayload.pageSize) || 100), 500);
      const lastPage = Math.max(1, Math.ceil(allItems.length / pageSize));
      const pageNumber = Math.min(Math.max(1, Number(rawPayload.pageNumber) || 1), lastPage);
      result.data.items = allItems.slice((pageNumber - 1) * pageSize, pageNumber * pageSize);
      result.data.totalCount = allItems.length;
      result.data.pageNumber = pageNumber;
      result.data.pageSize = pageSize;
    }

    return result;
  }

  /**
   * Resolves a consistent `salesmanName` field for salesman-applicable reports
   * using the actual HopKid response fields (`employee`, `employeeName`, `salesMan`)
   * with an optional DB fallback via `CommissionTransaction` by invoice number.
   */
  private async enrichSalesmanName(items: any[]): Promise<any[]> {
    if (!Array.isArray(items) || items.length === 0) return items;

    const extractDirectName = (row: Record<string, any>): string => {
      const candidates = [row.salesmanName, row.employee, row.employeeName, row.salesMan];
      for (const c of candidates) {
        if (typeof c === 'string' && c.trim().length > 0) {
          return c.trim();
        }
      }
      return '';
    };

    const missingInvoices = new Set<string>();
    for (const row of items) {
      if (!row || typeof row !== 'object') continue;
      if (!extractDirectName(row)) {
        const inv = typeof row.invoiceNo === 'string'
          ? row.invoiceNo.trim()
          : typeof row.voucherNo === 'string'
            ? row.voucherNo.trim()
            : '';
        if (inv) missingInvoices.add(inv);
      }
    }

    const dbSalesmanByInvoice = new Map<string, string>();
    if (missingInvoices.size > 0) {
      try {
        const invList = Array.from(missingInvoices);
        const txMatches = await prisma.commissionTransaction.findMany({
          where: {
            OR: [
              { invoiceNumber: { in: invList } },
              { billId: { in: invList } },
            ],
          },
          select: {
            invoiceNumber: true,
            billId: true,
            employee: {
              select: { firstName: true, lastName: true },
            },
          },
        });

        for (const tx of txMatches) {
          const fullName = `${tx.employee?.firstName || ''} ${tx.employee?.lastName || ''}`.trim();
          if (!fullName) continue;
          if (tx.invoiceNumber && !dbSalesmanByInvoice.has(tx.invoiceNumber.trim())) {
            dbSalesmanByInvoice.set(tx.invoiceNumber.trim(), fullName);
          }
          if (tx.billId && !dbSalesmanByInvoice.has(tx.billId.trim())) {
            dbSalesmanByInvoice.set(tx.billId.trim(), fullName);
          }
        }
      } catch (err) {
        // DB fallback is best-effort; never fail a HopKid report if DB lookup is unavailable.
        console.warn('[HopKidReportService] DB salesman lookup skipped:', err instanceof Error ? err.message : err);
      }
    }

    return items.map((row) => {
      if (!row || typeof row !== 'object') return row;
      const direct = extractDirectName(row);
      const inv = typeof row.invoiceNo === 'string'
        ? row.invoiceNo.trim()
        : typeof row.voucherNo === 'string'
          ? row.voucherNo.trim()
          : '';
      const resolved = direct || (inv ? dbSalesmanByInvoice.get(inv) || '' : '') || 'Not Assigned';
      return {
        ...row,
        salesmanName: resolved,
      };
    });
  }

  /**
   * Strips repeated per-row `totalCount` metadata from individual report rows
   * so overall record count is only returned at the report envelope / totals level.
   */
  private stripRowTotalCount(items: any[]): any[] {
    if (!Array.isArray(items) || items.length === 0) return items;
    return items.map((row) => {
      if (!row || typeof row !== 'object' || !('totalCount' in row)) return row;
      const { totalCount: _removedTotalCount, ...rest } = row;
      return rest;
    });
  }

  /**
   * Normalizes paginated or raw array responses into a consistent structure.
   */
  private normalizeResponse(
    response: any,
    isExport: boolean,
    fallbackPageNumber = 1,
    fallbackPageSize = 100
  ): HopKidReportResult {
    const rawData = response?.data;

    // Case 1: Standard paginated object { items: [], totalCount: 2237, pageNumber: 1, pageSize: 100, totals: {} }
    if (rawData && typeof rawData === 'object' && !Array.isArray(rawData) && Array.isArray(rawData.items)) {
      const rowTotalCount = typeof rawData.items[0]?.totalCount === 'number' ? rawData.items[0].totalCount : undefined;
      const totalCount =
        typeof rawData.totalCount === 'number'
          ? rawData.totalCount
          : rowTotalCount ?? rawData.items.length;
      const items = this.stripRowTotalCount(rawData.items);
      return {
        success: true,
        message: response?.message || '',
        data: {
          items,
          totalCount,
          pageNumber: typeof rawData.pageNumber === 'number' ? rawData.pageNumber : fallbackPageNumber,
          pageSize: typeof rawData.pageSize === 'number' ? rawData.pageSize : fallbackPageSize,
          totals: rawData.totals || null,
        },
        isExport,
      };
    }

    // Case 2: Plain array returned (e.g. isExport: true, GET endpoints, or special stock reports)
    if (Array.isArray(rawData)) {
      const rowTotalCount = typeof rawData[0]?.totalCount === 'number' ? rawData[0].totalCount : undefined;
      const totalCount = rowTotalCount ?? rawData.length;
      const items = this.stripRowTotalCount(rawData);
      return {
        success: true,
        message: response?.message || '',
        data: {
          items,
          totalCount,
          pageNumber: 1,
          pageSize: items.length,
          totals: null,
        },
        isExport,
      };
    }

    // Case 3: Empty or null data
    return {
      success: true,
      message: response?.message || 'No records found.',
      data: {
        items: [],
        totalCount: 0,
        pageNumber: fallbackPageNumber,
        pageSize: fallbackPageSize,
        totals: null,
      },
      isExport,
    };
  }
}

export const hopkidReportService = new HopKidReportService();

