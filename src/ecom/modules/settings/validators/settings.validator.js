const Joi = require('joi');

const upsertSettingSchema = Joi.object({
  value: Joi.any().required(),
  group: Joi.string().max(60).default('general'),
});

module.exports = { upsertSettingSchema };
