const Joi = require('joi');
const { METHODS } = require('../constants/payments.constants');

const confirmPaymentSchema = Joi.object({
  orderId: Joi.string().uuid().required(),
  idempotencyKey: Joi.string().max(120).optional(),
  method: Joi.string().valid(...METHODS).required(),
  provider: Joi.string().max(60).optional(),
  transactionRef: Joi.string().max(140).optional(),
  amount: Joi.number().positive().required(),
});

module.exports = { confirmPaymentSchema };
