const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/attributes.service');

const list = asyncHandler(async (_req, res) => {
  const data = await service.listAttributes();
  return apiResponse.success(res, { message: 'Attributes retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createAttribute(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Attribute created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateAttribute(req.params.id, req.body);
  return apiResponse.success(res, { message: 'Attribute updated', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteAttribute(req.params.id);
  return apiResponse.success(res, { message: 'Attribute deleted' });
});

const listSizes = asyncHandler(async (_req, res) => {
  const data = await service.listValuesByCode('size');
  return apiResponse.success(res, { message: 'Sizes retrieved', data });
});

const createSize = asyncHandler(async (req, res) => {
  const data = await service.createValueByCode('size', req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Size created', data });
});

const listColors = asyncHandler(async (_req, res) => {
  const data = await service.listValuesByCode('color');
  return apiResponse.success(res, { message: 'Colors retrieved', data });
});

const createColor = asyncHandler(async (req, res) => {
  const data = await service.createValueByCode('color', req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Color created', data });
});

const updateValue = asyncHandler(async (req, res) => {
  const data = await service.updateValue(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Attribute value updated', data });
});

const removeValue = asyncHandler(async (req, res) => {
  await service.deleteValue(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Attribute value deleted' });
});

module.exports = {
  list,
  create,
  update,
  remove,
  listSizes,
  createSize,
  listColors,
  createColor,
  updateValue,
  removeValue,
};
