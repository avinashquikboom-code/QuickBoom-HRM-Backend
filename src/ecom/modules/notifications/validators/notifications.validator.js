const Joi = require('joi');

const sendNotificationSchema = Joi.object({
  userId: Joi.string().uuid().optional(),
  title: Joi.string().min(1).max(160).required(),
  body: Joi.string().min(1).max(500).required(),
  type: Joi.string().max(40).default('GENERAL'),
  data: Joi.object().default({}),
  fcmToken: Joi.string().max(512).allow(null, '').optional(),
});

module.exports = { sendNotificationSchema };
