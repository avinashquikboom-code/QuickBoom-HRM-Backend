const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/marketing.service');

const listBanners = asyncHandler(async (req, res) => {
  const data = await service.getBanners(req.query);
  return apiResponse.success(res, { message: 'Banners retrieved', data });
});

const listCampaigns = asyncHandler(async (_req, res) => {
  const data = await service.getCampaigns();
  return apiResponse.success(res, { message: 'Campaigns retrieved', data });
});

const upload = asyncHandler(async (req, res) => {
  const data = await service.uploadMedia(req.file);
  return apiResponse.created(res, { message: 'Media uploaded', data });
});

const createCampaign = asyncHandler(async (req, res) => {
  const data = await service.createCampaign(req.body);
  return apiResponse.created(res, { message: 'Campaign created', data });
});

const createBanner = asyncHandler(async (req, res) => {
  const data = await service.createBanner(req.body);
  return apiResponse.created(res, { message: 'Banner created', data });
});

module.exports = { listBanners, listCampaigns, upload, createCampaign, createBanner };
