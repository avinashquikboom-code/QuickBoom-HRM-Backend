const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/integrations.service');

const list = asyncHandler(async (_req, res) => {
  const data = await service.listIntegrations();
  return apiResponse.success(res, { message: 'Integrations retrieved', data });
});

const getOne = asyncHandler(async (req, res) => {
  const data = await service.getIntegration(req.params.provider);
  return apiResponse.success(res, { message: 'Integration retrieved', data });
});

const configure = asyncHandler(async (req, res) => {
  const data = await service.configureIntegration(req.params.provider, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Integration configuration saved', data });
});

const test = asyncHandler(async (req, res) => {
  const data = await service.testIntegration(req.params.provider, req.user?.id);
  return apiResponse.success(res, {
    message: data.ok ? 'Connection test succeeded' : 'Connection test failed',
    data,
  });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.toggleIntegrationStatus(
    req.params.provider,
    req.body.isEnabled,
    req.user?.id
  );
  return apiResponse.success(res, { message: 'Integration status updated', data });
});

module.exports = {
  list,
  getOne,
  configure,
  test,
  updateStatus,
};
