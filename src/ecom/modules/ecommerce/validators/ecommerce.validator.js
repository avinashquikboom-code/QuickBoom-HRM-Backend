const Joi = require('joi');

const addCartItemSchema = Joi.object({
  variantId: Joi.string().uuid().required(),
  quantity: Joi.number().integer().min(1).max(99).default(1),
});

const updateCartItemSchema = Joi.object({
  quantity: Joi.number().integer().min(1).max(99).required(),
});

const mergeCartSchema = Joi.object({
  items: Joi.array()
    .items(
      Joi.object({
        variantId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).max(99).default(1),
      })
    )
    .max(100)
    .required(),
});

const createOrderSchema = Joi.object({
  idempotencyKey: Joi.string().max(120).optional(),
  channel: Joi.string().valid('ECOM_WEB', 'ECOM_APP', 'POS').default('ECOM_WEB'),
  warehouseId: Joi.string().uuid().optional(),
  couponCode: Joi.string().max(40).allow(null, '').optional(),
  shippingAddress: Joi.object().optional(),
  paymentMethod: Joi.string().valid('CASH', 'CARD', 'UPI', 'ONLINE', 'COD', 'WALLET').default('ONLINE'),
  notes: Joi.string().max(500).allow('', null).optional(),
  items: Joi.array()
    .items(
      Joi.object({
        variantId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).required(),
      })
    )
    .min(1)
    .optional(),
});

const updateOrderStatusSchema = Joi.object({
  status: Joi.string()
    .valid('PENDING', 'CONFIRMED', 'PACKED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED')
    .required(),
});

module.exports = {
  addCartItemSchema,
  updateCartItemSchema,
  mergeCartSchema,
  createOrderSchema,
  updateOrderStatusSchema,
};
