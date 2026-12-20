const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/product-reviews.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listReviews(req.query);
  return apiResponse.success(res, { message: 'Product reviews retrieved', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getReviewStats();
  return apiResponse.success(res, { message: 'Product review statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getReviewById(req.params.id);
  return apiResponse.success(res, { message: 'Product review retrieved', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.moderateReview(req.params.id, req.body.status, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Review status updated', data });
});

const approve = asyncHandler(async (req, res) => {
  const data = await service.moderateReview(req.params.id, 'APPROVED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Review approved', data });
});

const reject = asyncHandler(async (req, res) => {
  const data = await service.moderateReview(req.params.id, 'REJECTED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Review rejected', data });
});

const flag = asyncHandler(async (req, res) => {
  const data = await service.moderateReview(req.params.id, 'FLAGGED', req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Review flagged', data });
});

const history = asyncHandler(async (req, res) => {
  const data = await service.getReviewHistory(req.params.id);
  return apiResponse.success(res, { message: 'Review moderation history retrieved', data });
});

module.exports = {
  list,
  stats,
  detail,
  updateStatus,
  approve,
  reject,
  flag,
  history,
};
