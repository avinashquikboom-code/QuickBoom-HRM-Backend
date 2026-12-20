const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/settings.service');

const getPublic = asyncHandler(async (_req, res) => {
  const data = await service.getPublicSettings();
  return apiResponse.success(res, { message: 'Public frontend settings', data });
});

const upsert = asyncHandler(async (req, res) => {
  const data = await service.saveSetting(req.params.key, req.body);
  return apiResponse.success(res, { message: 'Setting saved', data });
});

module.exports = { getPublic, upsert };
