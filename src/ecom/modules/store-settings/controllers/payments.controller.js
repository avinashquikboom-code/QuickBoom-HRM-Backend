const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const paymentsService = require('../services/payments.service');
const gstService = require('../services/gst.service');

const getPayments = asyncHandler(async (_req, res) => {
  const data = await paymentsService.getPaymentSettings();
  return apiResponse.success(res, { message: 'Payment settings retrieved', data });
});

const updatePayments = asyncHandler(async (req, res) => {
  const data = await paymentsService.updateGatewaySettings(req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Payment gateway settings updated', data });
});

const updateMethod = asyncHandler(async (req, res) => {
  const data = await paymentsService.updatePaymentMethod(req.params.methodId, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Payment method updated', data });
});

const testGateway = asyncHandler(async (req, res) => {
  const data = await paymentsService.testGateway(req.params.gatewayId, req.user?.id);
  return apiResponse.success(res, {
    message: data.ok ? 'Gateway test succeeded' : 'Gateway test failed',
    data,
  });
});

const getGst = asyncHandler(async (_req, res) => {
  const data = await gstService.getGstSettings();
  return apiResponse.success(res, { message: 'GST settings retrieved', data });
});

const updateGst = asyncHandler(async (req, res) => {
  const data = await gstService.updateGstSettings(req.body, req.user?.id);
  return apiResponse.success(res, { message: 'GST settings updated', data });
});

module.exports = {
  getPayments,
  updatePayments,
  updateMethod,
  testGateway,
  getGst,
  updateGst,
};
