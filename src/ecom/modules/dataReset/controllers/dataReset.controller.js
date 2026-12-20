const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/dataReset.service');

const overview = asyncHandler(async (_req, res) => {
  const data = await service.getOverview();
  return apiResponse.success(res, { message: 'Data reset overview retrieved', data });
});

const preview = asyncHandler(async (req, res) => {
  const data = await service.previewReset(req.body);
  return apiResponse.success(res, { message: 'Data reset dependency preview generated', data });
});

const execute = asyncHandler(async (req, res) => {
  const data = await service.executeReset(req.body, req.user);
  return apiResponse.success(res, { message: 'Data reset operation completed', data });
});

const history = asyncHandler(async (req, res) => {
  const page = Number(req.query.page) || 1;
  const limit = Number(req.query.limit) || 20;
  const { items, total } = await service.listHistory({ page, limit });
  return apiResponse.success(res, {
    message: 'Data reset history retrieved',
    data: items,
    meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
});

const details = asyncHandler(async (req, res) => {
  const data = await service.getOperationDetails(req.params.id);
  return apiResponse.success(res, { message: 'Data reset operation details retrieved', data });
});

module.exports = {
  overview,
  preview,
  execute,
  history,
  details,
};
