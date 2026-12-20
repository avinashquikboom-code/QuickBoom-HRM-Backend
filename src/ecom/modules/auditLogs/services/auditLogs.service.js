const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/auditLogs.repository');

const escapeCsv = (val) => {
  if (val === null || val === undefined) return '""';
  let str = String(val).replace(/"/g, '""');
  if (/^[=+\-@]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str}"`;
};

const listAuditLogs = async (query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));

  const filters = {
    search: query.search,
    module: query.module,
    action: query.action,
    status: query.status,
    actorUserId: query.userId || query.actorUserId,
    entityType: query.entityType,
    startDate: query.startDate,
    endDate: query.endDate,
  };

  const { items, total } = await repo.listLogs({
    filters,
    skip: (page - 1) * limit,
    limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });

  return {
    items,
    meta: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
};

const getAuditLogDetail = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Audit log entry not found', 404);
  return item;
};

const getAuditStats = (query) =>
  repo.getStats({
    startDate: query.startDate,
    endDate: query.endDate,
  });

const exportAuditLogsCsv = async (query, actor) => {
  const filters = {
    search: query.search,
    module: query.module,
    action: query.action,
    status: query.status,
    actorUserId: query.userId || query.actorUserId,
    entityType: query.entityType,
    startDate: query.startDate,
    endDate: query.endDate,
  };

  const rows = await repo.findForExport({ filters, limit: 5000 });

  await auditLogService.record({
    actorId: actor?.id,
    actor,
    action: 'AUDIT_LOG_EXPORTED',
    module: 'Audit Logs',
    entityType: 'AuditLog',
    description: `Exported ${rows.length} audit log records to CSV`,
    metadata: { filters, count: rows.length },
  });

  const headers = [
    'Activity ID',
    'Timestamp',
    'User Name',
    'User Email',
    'User Role',
    'Module',
    'Action',
    'Entity Type',
    'Entity ID',
    'Description',
    'IP Address',
    'Status',
    'Request ID',
  ];

  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((r) =>
      [
        r.id,
        r.createdAt ? new Date(r.createdAt).toISOString() : '',
        r.actorNameSnapshot || '',
        r.actorEmailSnapshot || '',
        r.actorRoleSnapshot || '',
        r.module || '',
        r.action || '',
        r.entityType || '',
        r.entityId || '',
        r.description || '',
        r.ipAddress || '',
        r.status || '',
        r.requestId || '',
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  return lines.join('\n');
};

const getFilterOptions = () => repo.getFilterOptions();

module.exports = {
  listAuditLogs,
  getAuditLogDetail,
  getAuditStats,
  getFilterOptions,
  exportAuditLogsCsv,
};
