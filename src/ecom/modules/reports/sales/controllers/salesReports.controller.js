const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/salesReports.service');

const overview = asyncHandler(async (req, res) => {
  const data = await service.getOverview(req.query);
  return apiResponse.success(res, { message: 'Sales overview retrieved', data });
});

const trends = asyncHandler(async (req, res) => {
  const data = await service.getTrends(req.query);
  return apiResponse.success(res, { message: 'Sales trends retrieved', data });
});

const channels = asyncHandler(async (req, res) => {
  const data = await service.getChannels(req.query);
  return apiResponse.success(res, { message: 'Channel sales retrieved', data });
});

const products = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getProductsPerformance(req.query);
  return apiResponse.success(res, { message: 'Product sales retrieved', data: items, meta });
});

const categories = asyncHandler(async (req, res) => {
  const data = await service.getCategoriesPerformance(req.query);
  return apiResponse.success(res, { message: 'Category sales retrieved', data });
});

const payments = asyncHandler(async (req, res) => {
  const data = await service.getPaymentAnalytics(req.query);
  return apiResponse.success(res, { message: 'Payment analytics retrieved', data });
});

const orderStatus = asyncHandler(async (req, res) => {
  const data = await service.getOrderStatusBreakdown(req.query);
  return apiResponse.success(res, { message: 'Order status breakdown retrieved', data });
});

const transactions = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getTransactions(req.query);
  return apiResponse.success(res, { message: 'Sales transactions retrieved', data: items, meta });
});

const exportReport = asyncHandler(async (req, res) => {
  const csv = await service.exportSalesCsv(req.query, req.user?.id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-sales-report.csv"');
  return res.status(200).send(csv);
});

module.exports = {
  overview,
  trends,
  channels,
  products,
  categories,
  payments,
  orderStatus,
  transactions,
  exportReport,
};
