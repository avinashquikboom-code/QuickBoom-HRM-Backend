const Joi = require('joi');
const { PAYMENT_METHODS } = require('../constants/pos.constants');

const openSessionSchema = Joi.object({
  warehouseId: Joi.string().uuid().required(),
  openingCash: Joi.number().min(0).default(0),
});

const closeSessionSchema = Joi.object({
  closingCash: Joi.number().min(0).required(),
});

const posCheckoutSchema = Joi.object({
  sessionId: Joi.string().uuid().required(),
  warehouseId: Joi.string().uuid().required(),
  idempotencyKey: Joi.string().max(120).optional(),
  couponCode: Joi.string().max(40).allow(null, '').optional(),
  paymentMethod: Joi.string().valid(...PAYMENT_METHODS).default('CASH'),
  referenceNo: Joi.string().max(120).optional(),
  items: Joi.array()
    .items(
      Joi.object({
        variantId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).required(),
      })
    )
    .min(1)
    .required(),
});

module.exports = { openSessionSchema, closeSessionSchema, posCheckoutSchema };
