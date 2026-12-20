const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/customerInsights.service');

const canViewPii = (req) =>
  req.user?.role === 'SUPER_ADMIN' || (req.user?.permissions || []).includes('customers.view');

const overview = asyncHandler(async (req, res) => {
  const data = await service.getOverview(req.query);
  return apiResponse.success(res, { message: 'Customer insights overview retrieved', data });
});

const acquisition = asyncHandler(async (req, res) => {
  const data = await service.getAcquisition(req.query);
  return apiResponse.success(res, { message: 'Customer acquisition retrieved', data });
});

const retention = asyncHandler(async (req, res) => {
  const data = await service.getRetention(req.query);
  return apiResponse.success(res, { message: 'Customer retention retrieved', data });
});

const cohorts = asyncHandler(async (req, res) => {
  const data = await service.getCohorts(req.query);
  return apiResponse.success(res, { message: 'Customer cohorts retrieved', data });
});

const lifetimeValue = asyncHandler(async (req, res) => {
  const data = await service.getLifetimeValue(req.query);
  return apiResponse.success(res, { message: 'Customer lifetime value retrieved', data });
});

const segments = asyncHandler(async (req, res) => {
  const data = await service.getSegments(req.query);
  return apiResponse.success(res, { message: 'Customer segments retrieved', data });
});

const segmentCustomers = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getSegmentCustomers(req.params.id, req.query, canViewPii(req));
  return apiResponse.success(res, { message: 'Segment customers retrieved', data: items, meta });
});

const topCustomers = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getTopCustomers(req.query, canViewPii(req));
  return apiResponse.success(res, { message: 'Top customers retrieved', data: items, meta });
});

const behavior = asyncHandler(async (req, res) => {
  const data = await service.getBehavior(req.query);
  return apiResponse.success(res, { message: 'Buying behavior retrieved', data });
});

const geography = asyncHandler(async (req, res) => {
  const data = await service.getGeography(req.query);
  return apiResponse.success(res, { message: 'Customer geography retrieved', data });
});

const channels = asyncHandler(async (req, res) => {
  const data = await service.getChannels(req.query);
  return apiResponse.success(res, { message: 'Channel customer insights retrieved', data });
});

const engagementAudiences = asyncHandler(async (req, res) => {
  const data = await service.getEngagementAudiences(req.query);
  return apiResponse.success(res, { message: 'Engagement audiences retrieved', data });
});

const exportReport = asyncHandler(async (req, res) => {
  const csv = await service.exportCsv(req.query, req.user?.id, canViewPii(req));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-customer-insights.csv"');
  return res.status(200).send(csv);
});

module.exports = {
  overview,
  acquisition,
  retention,
  cohorts,
  lifetimeValue,
  segments,
  segmentCustomers,
  topCustomers,
  behavior,
  geography,
  channels,
  engagementAudiences,
  exportReport,
};
