const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/refunds.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listRefunds(req.query);
  return apiResponse.success(res, { message: 'Refunds retrieved', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getRefundStats();
  return apiResponse.success(res, { message: 'Refund statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getRefundById(req.params.id);
  return apiResponse.success(res, { message: 'Refund retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createRefund(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Refund initiated', data });
});

const process = asyncHandler(async (req, res) => {
  const data = await service.processRefund(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Refund processed', data });
});

const retry = asyncHandler(async (req, res) => {
  const data = await service.retryRefund(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Refund retried', data });
});

const history = asyncHandler(async (req, res) => {
  const data = await service.getRefundHistory(req.params.id);
  return apiResponse.success(res, { message: 'Refund history retrieved', data });
});

module.exports = {
  list,
  stats,
  detail,
  create,
  process,
  retry,
  history,
};
