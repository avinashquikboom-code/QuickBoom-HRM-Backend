const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/payments.service');

const confirm = asyncHandler(async (req, res) => {
  const { payment, alreadyProcessed } = await service.confirmPayment(req.body);
  if (alreadyProcessed) {
    return apiResponse.success(res, { message: 'Payment already processed', data: payment });
  }
  return apiResponse.created(res, { message: 'Payment confirmed', data: payment });
});

const listForOrder = asyncHandler(async (req, res) => {
  const data = await service.getOrderPayments(req.params.orderId);
  return apiResponse.success(res, { message: 'Order payments retrieved', data });
});

module.exports = { confirm, listForOrder };
