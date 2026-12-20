const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/pos.service');

const openSession = asyncHandler(async (req, res) => {
  const data = await service.openSession(req.user.id, req.body);
  return apiResponse.created(res, { message: 'POS session opened', data });
});

const closeSession = asyncHandler(async (req, res) => {
  const data = await service.closeSession(req.params.id, req.body.closingCash);
  return apiResponse.success(res, { message: 'POS session closed', data });
});

const checkout = asyncHandler(async (req, res) => {
  const data = await service.checkout(req.body, req.user);
  return apiResponse.created(res, { message: 'POS sale completed', data });
});

const listSales = asyncHandler(async (_req, res) => {
  const data = await service.listSales();
  return apiResponse.success(res, { message: 'POS sales retrieved', data });
});

module.exports = { openSession, closeSession, checkout, listSales };
