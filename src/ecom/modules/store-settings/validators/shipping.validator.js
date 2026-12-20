const Joi = require('joi');

const zoneSchema = Joi.object({
  zoneName: Joi.string().min(2).max(120).required(),
  description: Joi.string().allow('', null).max(500).optional(),
  country: Joi.string().default('India'),
  state: Joi.string().allow('', null).max(80).optional(),
  city: Joi.string().allow('', null).max(80).optional(),
  district: Joi.string().allow('', null).max(80).optional(),
  pincodes: Joi.alternatives().try(Joi.array().items(Joi.string()), Joi.string()).default([]),
  shippingCharge: Joi.number().min(0).required(),
  freeShippingThreshold: Joi.number().min(0).allow(null).optional(),
  minOrderAmount: Joi.number().min(0).allow(null).optional(),
  maxOrderWeight: Joi.number().min(0).allow(null).optional(),
  estimatedDays: Joi.number().integer().min(1).max(60).default(3),
  priority: Joi.number().integer().min(0).max(100).default(0),
  isActive: Joi.boolean().default(true),
});

const updateZoneSchema = zoneSchema.fork(['zoneName', 'shippingCharge'], (s) => s.optional());

const zoneStatusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

const shippingMethodSchema = Joi.object({
  code: Joi.string().min(2).max(40).required(),
  name: Joi.string().min(2).max(100).required(),
  description: Joi.string().allow('', null).max(300).optional(),
  charge: Joi.number().min(0).required(),
  estimatedDeliveryTime: Joi.string().min(2).max(80).required(),
  minOrderAmount: Joi.number().min(0).allow(null).optional(),
  isActive: Joi.boolean().default(true),
});

const updateMethodSchema = shippingMethodSchema.fork(['code', 'name', 'charge', 'estimatedDeliveryTime'], (s) => s.optional());

const updateCourierSchema = Joi.object({
  isEnabled: Joi.boolean().optional(),
  mode: Joi.string().valid('test', 'live').optional(),
  publicConfig: Joi.object().unknown(true).optional(),
  password: Joi.string().allow('', null).optional(),
  apiToken: Joi.string().allow('', null).optional(),
  supportedServices: Joi.array().items(Joi.string()).optional(),
});

const calculateShippingSchema = Joi.object({
  pincode: Joi.string().allow('', null).optional(),
  state: Joi.string().allow('', null).optional(),
  cartValue: Joi.number().min(0).default(0),
  weight: Joi.number().min(0).default(0),
  methodCode: Joi.string().default('STANDARD'),
});

module.exports = {
  zoneSchema,
  updateZoneSchema,
  zoneStatusSchema,
  shippingMethodSchema,
  updateMethodSchema,
  updateCourierSchema,
  calculateShippingSchema,
};
