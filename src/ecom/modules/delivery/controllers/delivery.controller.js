const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/delivery.service');

const assign = asyncHandler(async (req, res) => {
  const data = await service.assignDelivery(req.body, req.user);
  return apiResponse.created(res, { message: 'Delivery assigned', data });
});

const listAssigned = asyncHandler(async (req, res) => {
  const data = await service.listAssigned(req.user, req.query);
  return apiResponse.success(res, { message: 'Assigned deliveries retrieved', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.updateStatus(req.params.id, req.body, req.user);
  return apiResponse.success(res, { message: 'Delivery status updated', data });
});

const recordLocation = asyncHandler(async (req, res) => {
  const data = await service.recordLocation(req.params.id, req.body, req.user);
  if (data.disabled) {
    return apiResponse.success(res, { message: 'Location tracking is disabled by configuration' });
  }
  return apiResponse.created(res, { message: 'Location recorded', data });
});

module.exports = { assign, listAssigned, updateStatus, recordLocation };
