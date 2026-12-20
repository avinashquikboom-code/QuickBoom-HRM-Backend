const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/general.service');

const getGeneral = asyncHandler(async (_req, res) => {
  const data = await service.getGeneralSettings();
  return apiResponse.success(res, { message: 'Store general settings retrieved', data });
});

const updateGeneral = asyncHandler(async (req, res) => {
  const data = await service.updateGeneralSettings(req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Store general settings updated', data });
});

const uploadLogo = asyncHandler(async (req, res) => {
  const type = req.query.type === 'favicon' ? 'favicon' : 'logo';
  const data = await service.uploadStoreLogo(req.file, type, req.user?.id);
  return apiResponse.success(res, { message: `Store ${type} updated`, data });
});

const removeLogo = asyncHandler(async (req, res) => {
  const type = req.query.type === 'favicon' ? 'favicon' : 'logo';
  const data = await service.removeStoreLogo(type, req.user?.id);
  return apiResponse.success(res, { message: `Store ${type} removed`, data });
});

module.exports = {
  getGeneral,
  updateGeneral,
  uploadLogo,
  removeLogo,
};
