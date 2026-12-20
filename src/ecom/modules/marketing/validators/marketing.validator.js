const Joi = require('joi');

const campaignSchema = Joi.object({
  title: Joi.string().min(2).max(160).required(),
  description: Joi.string().allow('', null).optional(),
  mediaType: Joi.string().valid('IMAGE', 'VIDEO').default('IMAGE'),
  mediaUrl: Joi.string().allow('', null).optional(),
  startDate: Joi.date().required(),
  endDate: Joi.date().min(Joi.ref('startDate')).required(),
  priority: Joi.number().integer().default(0),
  isActive: Joi.boolean().default(true),
});

const bannerSchema = Joi.object({
  campaignId: Joi.string().uuid().allow(null).optional(),
  title: Joi.string().min(2).max(160).required(),
  subtitle: Joi.string().allow('', null).optional(),
  imageUrl: Joi.string().required(),
  videoUrl: Joi.string().allow('', null).optional(),
  linkUrl: Joi.string().allow('', null).optional(),
  placement: Joi.string().default('HOME_HERO'),
  priority: Joi.number().integer().default(0),
  startsAt: Joi.date().allow(null).optional(),
  endsAt: Joi.date().allow(null).optional(),
  isActive: Joi.boolean().default(true),
});

module.exports = { campaignSchema, bannerSchema };
