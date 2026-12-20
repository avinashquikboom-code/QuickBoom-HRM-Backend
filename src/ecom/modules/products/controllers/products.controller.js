const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const productsService = require('../services/products.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await productsService.listProducts(req.query);
  return apiResponse.success(res, { message: 'Products retrieved', data: items, meta });
});

const getOne = asyncHandler(async (req, res) => {
  const data = await productsService.getProduct(req.params.idOrSlug);
  return apiResponse.success(res, { message: 'Product retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await productsService.createProduct(req.body);
  return apiResponse.created(res, { message: 'Product created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await productsService.updateProduct(req.params.id, req.body);
  return apiResponse.success(res, { message: 'Product updated', data });
});

const remove = asyncHandler(async (req, res) => {
  await productsService.deleteProduct(req.params.id);
  return apiResponse.success(res, { message: 'Product deleted' });
});

module.exports = { list, getOne, create, update, remove };
