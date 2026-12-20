const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/auditLogs.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listAuditLogs(req.query);
  return apiResponse.success(res, {
    message: 'Audit logs retrieved',
    data: items,
    meta,
  });
});

const stats = asyncHandler(async (req, res) => {
  const data = await service.getAuditStats(req.query);
  return apiResponse.success(res, {
    message: 'Audit log statistics retrieved',
    data,
  });
});

const filters = asyncHandler(async (_req, res) => {
  const data = await service.getFilterOptions();
  return apiResponse.success(res, {
    message: 'Audit log filter options retrieved',
    data,
  });
});

const exportCsv = asyncHandler(async (req, res) => {
  const csv = await service.exportAuditLogsCsv(req.query, req.user);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="hopkid-audit-logs-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  return res.status(200).send(csv);
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getAuditLogDetail(req.params.id);
  return apiResponse.success(res, {
    message: 'Audit log entry retrieved',
    data,
  });
});

module.exports = {
  list,
  stats,
  filters,
  exportCsv,
  detail,
};
