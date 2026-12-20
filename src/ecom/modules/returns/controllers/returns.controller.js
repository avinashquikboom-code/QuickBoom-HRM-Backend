const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/returns.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listReturns(req.query);
  return apiResponse.success(res, { message: 'Return requests retrieved', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getReturnStats();
  return apiResponse.success(res, { message: 'Return statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getReturnById(req.params.id);
  return apiResponse.success(res, { message: 'Return request retrieved', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, req.body.status, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Return status updated', data });
});

const approve = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, 'APPROVED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Return approved', data });
});

const reject = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, 'REJECTED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Return rejected', data });
});

const requestInfo = asyncHandler(async (req, res) => {
  const data = await service.requestInformation(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Additional information requested', data });
});

const schedulePickup = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, 'PICKUP_SCHEDULED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Pickup scheduled', data });
});

const receive = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, 'RECEIVED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Return marked as received', data });
});

const completeInspection = asyncHandler(async (req, res) => {
  const data = await service.transitionStatus(req.params.id, 'INSPECTED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Inspection completed', data });
});

const history = asyncHandler(async (req, res) => {
  const data = await service.getReturnHistory(req.params.id);
  return apiResponse.success(res, { message: 'Return history retrieved', data });
});

module.exports = {
  list,
  stats,
  detail,
  updateStatus,
  approve,
  reject,
  requestInfo,
  schedulePickup,
  receive,
  completeInspection,
  history,
};
