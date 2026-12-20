const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const transferService = require('../services/stock-transfer.service');

const listTransfers = asyncHandler(async (req, res) => {
  const { items, meta } = await transferService.listTransfers(req.query);
  return apiResponse.success(res, { message: 'Stock transfers retrieved', data: items, meta });
});

const getTransfer = asyncHandler(async (req, res) => {
  const data = await transferService.getTransferById(req.params.id);
  return apiResponse.success(res, { message: 'Stock transfer retrieved', data });
});

const createTransfer = asyncHandler(async (req, res) => {
  const data = await transferService.createTransfer(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Stock transfer created', data });
});

const submitTransfer = asyncHandler(async (req, res) => {
  const data = await transferService.submitTransfer(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Stock transfer submitted', data });
});

const receiveTransfer = asyncHandler(async (req, res) => {
  const data = await transferService.receiveTransfer(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Stock transfer received', data });
});

const cancelTransfer = asyncHandler(async (req, res) => {
  const data = await transferService.cancelTransfer(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Stock transfer cancelled', data });
});

module.exports = {
  listTransfers,
  getTransfer,
  createTransfer,
  submitTransfer,
  receiveTransfer,
  cancelTransfer,
};
