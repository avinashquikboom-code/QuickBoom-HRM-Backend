const Joi = require('joi');

const assignDeliverySchema = Joi.object({
  orderId: Joi.string().uuid().required(),
  agentUserId: Joi.string().uuid().required(),
  notes: Joi.string().max(300).allow('', null).optional(),
});

const updateDeliveryStatusSchema = Joi.object({
  status: Joi.string().valid('PICKED_UP', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED').required(),
  failureReason: Joi.string().max(300).allow('', null).optional(),
  proofOfDeliveryUrl: Joi.string().max(500).allow('', null).optional(),
  recipientName: Joi.string().max(120).allow('', null).optional(),
  notes: Joi.string().max(300).allow('', null).optional(),
});

const locationSchema = Joi.object({
  latitude: Joi.number().min(-90).max(90).required(),
  longitude: Joi.number().min(-180).max(180).required(),
});

module.exports = { assignDeliverySchema, updateDeliveryStatusSchema, locationSchema };
