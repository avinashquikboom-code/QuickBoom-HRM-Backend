const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/reports.service');

const salesSummary = asyncHandler(async (_req, res) => {
  const data = await service.getSalesSummary();
  return apiResponse.success(res, { message: 'Sales summary report', data });
});

const inventorySummary = asyncHandler(async (_req, res) => {
  const data = await service.getInventorySummary();
  return apiResponse.success(res, { message: 'Inventory summary report', data });
});

module.exports = { salesSummary, inventorySummary };
