import { Router, Request, Response } from 'express';
import { Prisma, Role } from '@prisma/client';
import { prisma } from '../utils/db';
import { authMiddleware } from '../middlewares/authMiddleware';
import { roleMiddleware } from '../middlewares/roleMiddleware';
import { extractWebhookMeta, normalizeEventType } from '../utils/commissionHelper';
import { date, requireValue, CommissionInputError } from '../hrmCommission/normalize';

const router = Router();
const SUPERADMIN_ROLES = [Role.SUPER_ADMIN, Role.PLATFORM_ADMIN, Role.ADMIN];
const readers = [...SUPERADMIN_ROLES, Role.HR];

// Audit records are HRM data, never accessible via a POS store session.
router.use(
  authMiddleware,
  (req: any, res, next) => {
    if (req.user?.isPosStoreSession) {
      res.status(403).json({ success: false, message: 'HRM session required' });
      return;
    }
    next();
  },
  roleMiddleware(readers)
);

let indexesEnsured = false;
async function ensureWebhookAuditIndexes(): Promise<void> {
  if (indexesEnsured) return;
  indexesEnsured = true;
  const statements = [
    `CREATE INDEX IF NOT EXISTS "idx_webhooklog_created_at_id" ON "WebhookLog" ("createdAt" DESC, "id" DESC)`,
    `CREATE INDEX IF NOT EXISTS "idx_hopkidwebhooklog_created_at_id" ON "HopkidWebhookLog" ("createdAt" DESC, "id" DESC)`,
    `CREATE INDEX IF NOT EXISTS "idx_webhooklog_payload_md5" ON "WebhookLog" (md5("payload"))`,
    `CREATE INDEX IF NOT EXISTS "idx_hopkidwebhooklog_rawpayload_md5" ON "HopkidWebhookLog" (md5("rawPayload"))`,
    `CREATE INDEX IF NOT EXISTS "idx_hopkidwebhooklog_storeid" ON "HopkidWebhookLog" ("storeId") WHERE "storeId" IS NOT NULL`,
    `CREATE INDEX IF NOT EXISTS "idx_commission_txn_billid" ON "CommissionTransaction" ("billId")`,
    `CREATE INDEX IF NOT EXISTS "idx_commission_txn_invoiceno" ON "CommissionTransaction" ("invoiceNumber")`,
    `CREATE INDEX IF NOT EXISTS "idx_hrm_inbox_sourcelogid" ON "HrmCommissionInbox" ("sourceLogId")`,
  ];
  for (const sql of statements) {
    await prisma.$executeRawUnsafe(sql).catch(() => {});
  }
}

interface ParsedFilters {
  start: Date | null;
  end: Date | null;
  store: string | null;
  status: string | null;
  eventType: string | null;
  exchange: string | null;
  month: string | null;
  day: string | null;
  search: string;
}

function parseFilters(req: Request): ParsedFilters {
  const q = req.query;
  const start = q.fromDate ? date(String(q.fromDate), 'FROM') : null;
  const end = q.toDate ? new Date(date(String(q.toDate), 'TO').getTime() + 86400000) : null;
  requireValue(!start || !end || end > start, 'INVALID_DATE_RANGE');

  const storeRaw = q.store ? String(q.store).trim() : '';
  const store = storeRaw && !['ALL', 'all'].includes(storeRaw) ? storeRaw : null;

  const statusRaw = q.status ? String(q.status).trim().toUpperCase() : '';
  const status = statusRaw && statusRaw !== 'ALL' ? statusRaw : null;

  const eventRaw = q.eventType ? String(q.eventType).trim().toUpperCase().replace(/[\.\-]/g, '_') : '';
  const eventType = eventRaw && eventRaw !== 'ALL' ? eventRaw : null;

  const exRaw = q.exchange ? String(q.exchange).trim().toUpperCase() : '';
  const exchange = exRaw && exRaw !== 'ALL' ? exRaw : null;

  const monthRaw = q.month ? String(q.month).trim() : '';
  const month = /^\d{4}-\d{2}$/.test(monthRaw) ? monthRaw : null;

  const dayRaw = q.day ? String(q.day).trim().toUpperCase() : '';
  const day = dayRaw && dayRaw !== 'ALL' ? dayRaw : null;

  const search = String(q.search ?? '').trim();

  return { start, end, store, status, eventType, exchange, month, day, search };
}

function buildStatusCondition(status: string | null): Prisma.Sql {
  if (!status) return Prisma.sql`TRUE`;
  if (status === 'PROCESSING') {
    return Prisma.sql`b.status IN ('RECEIVED', 'PROCESSING')`;
  }
  return Prisma.sql`b.status = ${status}`;
}

function buildDateAndTypeConditions(f: ParsedFilters): Prisma.Sql {
  const dayMap: Record<string, number> = { SUN: 0, MON: 1, TUE: 2, WED: 3, THU: 4, FRI: 5, SAT: 6 };
  let daySql = Prisma.sql`TRUE`;
  if (f.day === 'WEEKDAY') {
    daySql = Prisma.sql`EXTRACT(DOW FROM b."createdAt") NOT IN (0, 6)`;
  } else if (f.day === 'WEEKEND') {
    daySql = Prisma.sql`EXTRACT(DOW FROM b."createdAt") IN (0, 6)`;
  } else if (f.day && dayMap[f.day] !== undefined) {
    daySql = Prisma.sql`EXTRACT(DOW FROM b."createdAt") = ${dayMap[f.day]}`;
  }

  let exchangeSql = Prisma.sql`TRUE`;
  if (f.exchange === 'EXCHANGE') {
    exchangeSql = Prisma.sql`(LOWER(COALESCE(b."eventType", '')) LIKE '%exchange%' OR b.payload ILIKE '%ExchangeInvoiceNo%' OR b.payload ILIKE '%SalesExchangeProductList%')`;
  } else if (f.exchange === 'SALE') {
    exchangeSql = Prisma.sql`NOT (LOWER(COALESCE(b."eventType", '')) LIKE '%exchange%' OR b.payload ILIKE '%ExchangeInvoiceNo%' OR b.payload ILIKE '%SalesExchangeProductList%')`;
  }

  let eventSql = Prisma.sql`TRUE`;
  if (f.eventType) {
    eventSql = Prisma.sql`UPPER(REPLACE(REPLACE(COALESCE(b."eventType", ''), '.', '_'), '-', '_')) = ${f.eventType}`;
  }

  return Prisma.sql`
    (${f.start}::timestamp IS NULL OR b."createdAt" >= ${f.start})
    AND (${f.end}::timestamp IS NULL OR b."createdAt" < ${f.end})
    AND (${f.month}::text IS NULL OR to_char(b."createdAt", 'YYYY-MM') = ${f.month})
    AND ${buildStatusCondition(f.status)}
    AND ${daySql}
    AND ${exchangeSql}
    AND ${eventSql}
  `;
}

/**
 * Lightweight base union of WebhookLog + unmatched HopkidWebhookLog.
 * Uses md5(payload) index check before exact text equality to avoid O(N^2) full-table text scans,
 * and avoids joining Employee/Store/CommissionTransaction until AFTER pagination (or when store/search filter requires it).
 */
function baseDeliveriesCte(): Prisma.Sql {
  return Prisma.sql`
    WITH base_deliveries AS (
      SELECT
        w.id,
        w."eventType",
        w.status,
        w.payload,
        w."billId",
        w.amount,
        w."errorMessage",
        w."createdAt",
        w."processedAt",
        w."employeeId" AS "rawEmployeeId",
        NULL::integer AS "rawStoreId",
        NULL::text AS "employeeCode",
        NULL::text AS "mobileNo",
        'WEBHOOK'::text AS source
      FROM "WebhookLog" w
      UNION ALL
      SELECT
        'hopkid-' || h.id AS id,
        NULL::text AS "eventType",
        CASE i.status
          WHEN 'PROCESSED' THEN 'SUCCESS'
          WHEN 'EXCEPTION' THEN 'FAILED'
          WHEN 'IGNORED' THEN 'IGNORED'
          ELSE 'RECEIVED'
        END AS status,
        h."rawPayload" AS payload,
        h."billId",
        h.amount,
        i.error AS "errorMessage",
        h."createdAt",
        i."processedAt",
        NULL::integer AS "rawEmployeeId",
        h."storeId" AS "rawStoreId",
        h."employeeCode",
        h."mobileNo",
        'RAW_INGRESS'::text AS source
      FROM "HopkidWebhookLog" h
      LEFT JOIN "HrmCommissionInbox" i ON i."sourceLogId" = h.id
      WHERE NOT EXISTS (
        SELECT 1 FROM "WebhookLog" w
        WHERE md5(w.payload) = md5(h."rawPayload") AND w.payload = h."rawPayload"
      )
    )
  `;
}

function enrichSql(fromCteName: string): Prisma.Sql {
  const tbl = Prisma.raw(fromCteName);
  return Prisma.sql`
    SELECT
      b.id,
      b."eventType",
      b.status,
      b.payload,
      b."billId",
      b.amount,
      b."errorMessage",
      b."createdAt",
      b."processedAt",
      b.source,
      COALESCE(b."rawEmployeeId", ct."employeeId", emp.id) AS "employeeId",
      COALESCE(
        NULLIF(concat_ws(' ', emp."firstName", emp."lastName"), ''),
        NULLIF(concat_ws(' ', ce."firstName", ce."lastName"), '')
      ) AS "employeeName",
      COALESCE(st.id, ct."storeId", emp."storeId") AS "storeId",
      COALESCE(st.name, cs.name, est.name) AS "storeName"
    FROM ${tbl} b
    LEFT JOIN LATERAL (
      SELECT c."employeeId", c."storeId"
      FROM "CommissionTransaction" c
      WHERE b."billId" IS NOT NULL AND (c."billId" = b."billId" OR c."invoiceNumber" = b."billId")
      LIMIT 1
    ) ct ON TRUE
    LEFT JOIN "Employee" emp ON (
      (b."rawEmployeeId" IS NOT NULL AND emp.id = b."rawEmployeeId")
      OR (b."rawEmployeeId" IS NULL AND b."employeeCode" IS NOT NULL AND emp."employeeCode" = b."employeeCode")
      OR (b."rawEmployeeId" IS NULL AND b."employeeCode" IS NULL AND b."mobileNo" IS NOT NULL AND emp."mobileNumber" = b."mobileNo")
    )
    LEFT JOIN "Employee" ce ON ce.id = ct."employeeId"
    LEFT JOIN LATERAL (
      SELECT h2."storeId"
      FROM "HopkidWebhookLog" h2
      WHERE b."rawStoreId" IS NULL AND md5(h2."rawPayload") = md5(b.payload) AND h2."rawPayload" = b.payload AND h2."storeId" IS NOT NULL
      ORDER BY h2."createdAt" ASC
      LIMIT 1
    ) hs ON TRUE
    LEFT JOIN "Store" st ON st.id = COALESCE(b."rawStoreId", hs."storeId", emp."storeId")
    LEFT JOIN "Store" cs ON cs.id = ct."storeId"
    LEFT JOIN "Store" est ON est.id = emp."storeId"
  `;
}

function fail(res: Response, error: any) {
  console.error('[Webhook audit query failed]', { code: error.code, kind: error.name, message: error.message });
  res.status(error instanceof CommissionInputError ? 400 : 500).json({
    success: false,
    message:
      error instanceof CommissionInputError
        ? error.message
        : 'Webhook audit data could not be loaded. Retry or contact the administrator.',
  });
}

router.get('/logs', async (req, res) => {
  try {
    await ensureWebhookAuditIndexes();
    const f = parseFilters(req);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit ?? 25)));
    const page = req.query.page ? Math.max(1, Number(req.query.page)) : null;
    const offset = page ? (page - 1) * limit : Math.max(0, Number(req.query.offset ?? 0));
    requireValue(Number.isSafeInteger(limit) && Number.isSafeInteger(offset), 'INVALID_PAGINATION');

    const baseCte = baseDeliveriesCte();
    const baseWhere = buildDateAndTypeConditions(f);
    const needsEnrichedFilter = Boolean(f.store || f.search);

    let rows: any[];
    let totalCount: number;

    if (!needsEnrichedFilter) {
      // Fast path: filter & paginate BEFORE joining Employee/Store/CommissionTransaction
      const [pagedRows, countRows] = await Promise.all([
        prisma.$queryRaw<any[]>(Prisma.sql`
          ${baseCte},
          paged AS (
            SELECT * FROM base_deliveries b
            WHERE ${baseWhere}
            ORDER BY b."createdAt" DESC, b.id DESC
            LIMIT ${limit} OFFSET ${offset}
          )
          ${enrichSql('paged')}
          ORDER BY b."createdAt" DESC, b.id DESC
        `),
        prisma.$queryRaw<any[]>(Prisma.sql`
          ${baseCte}
          SELECT COUNT(*) AS total FROM base_deliveries b WHERE ${baseWhere}
        `),
      ]);
      rows = pagedRows;
      totalCount = Number(countRows[0]?.total ?? 0);
    } else {
      // Filtered path with store or search: apply date/status/type filters first, then store/search
      const enrichedWhere = Prisma.sql`
        (${f.store}::text IS NULL OR "storeName" = ${f.store} OR "storeId"::text = ${f.store})
        AND (
          ${f.search} = ''
          OR COALESCE("billId", '') ILIKE ${'%' + f.search + '%'}
          OR COALESCE("employeeName", '') ILIKE ${'%' + f.search + '%'}
          OR COALESCE("storeName", '') ILIKE ${'%' + f.search + '%'}
          OR COALESCE("eventType", '') ILIKE ${'%' + f.search + '%'}
          OR CAST(COALESCE(amount, 0) AS text) ILIKE ${'%' + f.search + '%'}
        )
      `;

      const [pagedRows, countRows] = await Promise.all([
        prisma.$queryRaw<any[]>(Prisma.sql`
          ${baseCte},
          pre_filtered AS (
            SELECT * FROM base_deliveries b WHERE ${baseWhere}
          ),
          enriched AS (
            ${enrichSql('pre_filtered')}
          )
          SELECT * FROM enriched
          WHERE ${enrichedWhere}
          ORDER BY "createdAt" DESC, id DESC
          LIMIT ${limit} OFFSET ${offset}
        `),
        prisma.$queryRaw<any[]>(Prisma.sql`
          ${baseCte},
          pre_filtered AS (
            SELECT * FROM base_deliveries b WHERE ${baseWhere}
          ),
          enriched AS (
            ${enrichSql('pre_filtered')}
          )
          SELECT COUNT(*) AS total FROM enriched WHERE ${enrichedWhere}
        `),
      ]);
      rows = pagedRows;
      totalCount = Number(countRows[0]?.total ?? 0);
    }

    const data = rows.map((row) => {
      let payload: any = {};
      try {
        payload = JSON.parse(row.payload);
      } catch {
        /* Preserve original for audit inspection. */
      }
      const meta = extractWebhookMeta(payload);
      return {
        ...row,
        eventType: normalizeEventType(row.eventType ?? meta.eventType, 'UNKNOWN', payload),
        invoiceNumber: meta.invoiceNumber ?? null,
        billId: row.billId ?? meta.billId,
        amount: row.amount ?? meta.amount ?? null,
        storeName: row.storeName ?? meta.storeName ?? null,
      };
    });

    const currentPage = Math.floor(offset / limit) + 1;
    const totalPages = Math.max(1, Math.ceil(totalCount / limit));

    res.json({
      success: true,
      data,
      pagination: {
        total: totalCount,
        page: currentPage,
        limit,
        offset,
        totalPages,
      },
    });
  } catch (error) {
    fail(res, error);
  }
});

router.get('/stats', async (req, res) => {
  try {
    await ensureWebhookAuditIndexes();
    const f = parseFilters(req);
    const baseCte = baseDeliveriesCte();
    const baseWhere = buildDateAndTypeConditions({ ...f, status: null });

    const [rows, storeRows, monthRows] = await Promise.all([
      prisma.$queryRaw<any[]>(Prisma.sql`
        ${baseCte}
        SELECT
          COUNT(*) AS total,
          COUNT(*) FILTER (WHERE b.status = 'SUCCESS') AS success,
          COUNT(*) FILTER (WHERE b.status = 'FAILED') AS failed,
          COUNT(*) FILTER (WHERE b.status IN ('RECEIVED', 'PROCESSING')) AS processing,
          COALESCE(SUM(b.amount), 0) AS "totalAmount"
        FROM base_deliveries b
        WHERE ${baseWhere}
      `),
      prisma.$queryRaw<any[]>(Prisma.sql`SELECT name FROM "Store" ORDER BY name ASC`),
      prisma.$queryRaw<any[]>(Prisma.sql`
        SELECT DISTINCT to_char("createdAt", 'YYYY-MM') AS month
        FROM "WebhookLog"
        ORDER BY month DESC
      `),
    ]);

    const row = rows[0] ?? {};
    const total = Number(row.total ?? 0);
    const success = Number(row.success ?? 0);

    res.json({
      success: true,
      data: {
        total,
        success,
        failed: Number(row.failed ?? 0),
        processing: Number(row.processing ?? 0),
        totalAmount: Number(row.totalAmount ?? 0),
        successRate: total ? `${((success / total) * 100).toFixed(2)}%` : '—',
        filterOptions: {
          stores: storeRows.map((s) => s.name).filter(Boolean),
          months: monthRows.map((m) => m.month).filter(Boolean),
        },
      },
    });
  } catch (error) {
    fail(res, error);
  }
});

router.get('/logs/:id', async (req, res) => {
  try {
    const id = String(req.params.id);
    const raw = id.startsWith('hopkid-');
    const row = raw
      ? await prisma.hopkidWebhookLog.findUnique({ where: { id: id.slice(7) } })
      : await prisma.webhookLog.findUnique({ where: { id } });
    if (!row) {
      res.status(404).json({ success: false, message: 'Log not found' });
      return;
    }
    res.json({ success: true, data: row });
  } catch (error) {
    fail(res, error);
  }
});

export default router;
