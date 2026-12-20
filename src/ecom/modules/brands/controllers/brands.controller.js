const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/brands.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listBrands(req.query);
  return apiResponse.success(res, { message: 'Brands fetched successfully', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getStats();
  return apiResponse.success(res, { message: 'Brand statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getBrand(req.params.id);
  return apiResponse.success(res, { message: 'Brand retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createBrand(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Brand created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateBrand(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Brand updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.updateStatus(req.params.id, req.body.isActive, req.user?.id);
  return apiResponse.success(res, { message: 'Brand status updated', data });
});

const updateOrder = asyncHandler(async (req, res) => {
  const data = await service.updateOrder(req.params.id, req.body.displayOrder, req.user?.id);
  return apiResponse.success(res, { message: 'Brand display order updated', data });
});

const listProducts = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listBrandProducts(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Brand products retrieved', data: items, meta });
});

const uploadLogo = asyncHandler(async (req, res) => {
  const data = await service.uploadLogo(req.params.id, req.file, req.user?.id);
  return apiResponse.success(res, { message: 'Brand logo uploaded', data });
});

const removeLogo = asyncHandler(async (req, res) => {
  const data = await service.removeLogo(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Brand logo removed', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteBrand(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Brand deleted' });
});

module.exports = {
  list,
  stats,
  detail,
  create,
  update,
  updateStatus,
  updateOrder,
  listProducts,
  uploadLogo,
  removeLogo,
  remove,
};
