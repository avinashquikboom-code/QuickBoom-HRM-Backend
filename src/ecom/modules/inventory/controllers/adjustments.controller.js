const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const adjustmentService = require('../services/stock-adjustment.service');

const listAdjustments = asyncHandler(async (req, res) => {
  const { items, meta } = await adjustmentService.listAdjustments(req.query);
  return apiResponse.success(res, { message: 'Stock adjustments retrieved', data: items, meta });
});

const getAdjustment = asyncHandler(async (req, res) => {
  const data = await adjustmentService.getAdjustmentById(req.params.id);
  return apiResponse.success(res, { message: 'Stock adjustment retrieved', data });
});

const createAdjustment = asyncHandler(async (req, res) => {
  const data = await adjustmentService.createAdjustment(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Stock adjusted successfully', data });
});

const updateThreshold = asyncHandler(async (req, res) => {
  const data = await adjustmentService.updateThreshold(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Low-stock threshold updated', data });
});

const listReceipts = asyncHandler(async (req, res) => {
  const { items, meta } = await adjustmentService.listReceipts(req.query);
  return apiResponse.success(res, { message: 'Stock receipts retrieved', data: items, meta });
});

const receiveStock = asyncHandler(async (req, res) => {
  const data = await adjustmentService.receiveStock(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Stock received successfully', data });
});

module.exports = {
  listAdjustments,
  getAdjustment,
  createAdjustment,
  updateThreshold,
  listReceipts,
  receiveStock,
};
