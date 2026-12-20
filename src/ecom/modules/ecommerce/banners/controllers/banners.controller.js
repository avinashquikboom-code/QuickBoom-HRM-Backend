const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/banners.service');

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getBannerStats();
  return apiResponse.success(res, { message: 'Banner statistics retrieved', data });
});

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listBanners(req.query);
  return apiResponse.success(res, { message: 'Banners retrieved', data: items, meta });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getBannerById(req.params.id);
  return apiResponse.success(res, { message: 'Banner retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createBanner(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Banner created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateBanner(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Banner updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.updateBannerStatus(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Banner status updated', data });
});

const reorder = asyncHandler(async (req, res) => {
  const data = await service.reorderBanners(req.body.bannerIds, req.user.id);
  return apiResponse.success(res, { message: 'Banners reordered', data });
});

const duplicate = asyncHandler(async (req, res) => {
  const data = await service.duplicateBanner(req.params.id, req.user.id);
  return apiResponse.created(res, { message: 'Banner duplicated', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteBanner(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Banner deleted' });
});

const upload = asyncHandler(async (req, res) => {
  const data = await service.uploadBannerImage(req.file);
  return apiResponse.created(res, { message: 'Banner image uploaded', data });
});

const storefrontList = asyncHandler(async (req, res) => {
  const data = await service.listStorefrontBanners(req.query);
  return apiResponse.success(res, { message: 'Storefront banners retrieved', data });
});

module.exports = {
  stats,
  list,
  detail,
  create,
  update,
  updateStatus,
  reorder,
  duplicate,
  remove,
  upload,
  storefrontList,
};
