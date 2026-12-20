const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/categories.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listCategories(req.query);
  return apiResponse.success(res, { message: 'Categories fetched successfully', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getStats();
  return apiResponse.success(res, { message: 'Category statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getCategory(req.params.id);
  return apiResponse.success(res, { message: 'Category retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createCategory(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Category created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateCategory(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Category updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.updateStatus(req.params.id, req.body.isActive, req.user?.id);
  return apiResponse.success(res, { message: 'Category status updated', data });
});

const updateOrder = asyncHandler(async (req, res) => {
  const data = await service.updateOrder(req.params.id, req.body.displayOrder, req.user?.id);
  return apiResponse.success(res, { message: 'Category display order updated', data });
});

const listSubcategories = asyncHandler(async (req, res) => {
  const data = await service.listSubcategories(req.params.id);
  return apiResponse.success(res, { message: 'Subcategories retrieved', data });
});

const createSubcategory = asyncHandler(async (req, res) => {
  const data = await service.createSubcategory(req.params.id, req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Subcategory created', data });
});

const listProducts = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listCategoryProducts(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Category products retrieved', data: items, meta });
});

const uploadImage = asyncHandler(async (req, res) => {
  const data = await service.uploadImage(req.params.id, req.file, req.user?.id);
  return apiResponse.success(res, { message: 'Category image uploaded', data });
});

const removeImage = asyncHandler(async (req, res) => {
  const data = await service.removeImage(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Category image removed', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteCategory(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Category deleted' });
});

module.exports = {
  list,
  stats,
  detail,
  create,
  update,
  updateStatus,
  updateOrder,
  listSubcategories,
  createSubcategory,
  listProducts,
  uploadImage,
  removeImage,
  remove,
};
