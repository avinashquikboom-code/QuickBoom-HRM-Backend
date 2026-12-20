const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/campaigns.service');

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getStats();
  return apiResponse.success(res, { message: 'Campaign statistics retrieved', data });
});

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listCampaigns(req.query);
  return apiResponse.success(res, { message: 'Campaigns retrieved', data: items, meta });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getCampaignById(req.params.id);
  return apiResponse.success(res, { message: 'Campaign retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createCampaign(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Campaign created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateCampaign(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Campaign updated', data });
});

const remove = asyncHandler(async (req, res) => {
  await service.deleteDraftCampaign(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Draft campaign deleted' });
});

const publish = asyncHandler(async (req, res) => {
  const data = await service.publishCampaign(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Campaign published', data });
});

const pause = asyncHandler(async (req, res) => {
  const data = await service.pauseCampaign(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Campaign paused', data });
});

const archive = asyncHandler(async (req, res) => {
  const data = await service.archiveCampaign(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Campaign archived', data });
});

const duplicate = asyncHandler(async (req, res) => {
  const data = await service.duplicateCampaign(req.params.id, req.user.id);
  return apiResponse.created(res, { message: 'Campaign duplicated', data });
});

const preview = asyncHandler(async (req, res) => {
  const data = await service.getCampaignById(req.params.id);
  return apiResponse.success(res, { message: 'Campaign preview generated', data });
});

const uploadMedia = asyncHandler(async (req, res) => {
  const data = await service.uploadCampaignMedia(req.file);
  return apiResponse.created(res, { message: 'Campaign media uploaded', data });
});

const activePublic = asyncHandler(async (req, res) => {
  const data = await service.listActivePublicCampaigns(req.query);
  return apiResponse.success(res, { message: 'Active campaigns retrieved', data });
});

module.exports = {
  stats,
  list,
  detail,
  create,
  update,
  remove,
  publish,
  pause,
  archive,
  duplicate,
  preview,
  uploadMedia,
  activePublic,
};
