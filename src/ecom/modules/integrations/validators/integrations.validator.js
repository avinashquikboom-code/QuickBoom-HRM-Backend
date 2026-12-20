const Joi = require('joi');

const configureIntegrationSchema = Joi.object({
  environment: Joi.string().valid('test', 'live').optional(),
  isEnabled: Joi.boolean().optional(),
  config: Joi.object().unknown(true).required(),
});

const toggleStatusSchema = Joi.object({
  isEnabled: Joi.boolean().required(),
});

module.exports = {
  configureIntegrationSchema,
  toggleStatusSchema,
};
