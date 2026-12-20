const Joi = require('joi');
const { REFUND_METHODS } = require('../constants/refunds.constants');

const createRefundSchema = Joi.object({
  returnRequestId: Joi.string().uuid().optional(),
  orderId: Joi.string().uuid().required(),
  paymentId: Joi.string().uuid().optional(),
  refundAmount: Joi.number().positive().required(),
  refundMethod: Joi.string().valid(...REFUND_METHODS).default('MANUAL_BANK'),
  idempotencyKey: Joi.string().max(120).optional(),
  note: Joi.string().allow('', null).max(500).optional(),
});

const processRefundSchema = Joi.object({
  manualConfirmed: Joi.boolean().default(false),
  gatewayRefundId: Joi.string().allow('', null).max(120).optional(),
  note: Joi.string().allow('', null).max(500).optional(),
});

module.exports = {
  createRefundSchema,
  processRefundSchema,
};
