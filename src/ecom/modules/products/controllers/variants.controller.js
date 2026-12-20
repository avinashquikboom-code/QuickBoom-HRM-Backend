const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/variants.service');

const list = asyncHandler(async (req, res) => {
  const data = await service.listByProduct(req.params.id);
  return apiResponse.success(res, { message: 'Product variants retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createVariant(req.params.id, req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Variant created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateVariant(req.params.id, req.params.variantId, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Variant updated', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteVariant(req.params.id, req.params.variantId, req.user?.id);
  return apiResponse.success(res, { message: 'Variant archived' });
});

module.exports = { list, create, update, remove };
