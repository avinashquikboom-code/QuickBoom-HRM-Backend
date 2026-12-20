const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/templates.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listTemplates(req.query);
  return apiResponse.success(res, { message: 'Notification templates retrieved', data: items, meta });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getTemplateById(req.params.id);
  return apiResponse.success(res, { message: 'Notification template retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createTemplate(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Notification template created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateTemplate(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Notification template updated', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteTemplate(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Notification template deleted' });
});

const preview = asyncHandler(async (req, res) => {
  const data = await service.previewTemplate(req.params.id, req.body || {});
  return apiResponse.success(res, { message: 'Template preview rendered', data });
});

module.exports = {
  list,
  detail,
  create,
  update,
  remove,
  preview,
};
