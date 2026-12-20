const Joi = require('joi');
const { CATEGORY_MAP, RESET_SCOPES } = require('../constants/dataReset.constants');

const validCategoryKeys = Object.keys(CATEGORY_MAP);

const previewResetSchema = Joi.object({
  scope: Joi.string()
    .valid(...Object.values(RESET_SCOPES))
    .default(RESET_SCOPES.SELECTED_MODULES),
  categories: Joi.array()
    .items(Joi.string().valid(...validCategoryKeys))
    .min(1)
    .required(),
  selectedIds: Joi.object().pattern(Joi.string(), Joi.array().items(Joi.string())).optional(),
});

const executeResetSchema = Joi.object({
  scope: Joi.string()
    .valid(...Object.values(RESET_SCOPES))
    .default(RESET_SCOPES.SELECTED_MODULES),
  categories: Joi.array()
    .items(Joi.string().valid(...validCategoryKeys))
    .min(1)
    .required(),
  selectedIds: Joi.object().pattern(Joi.string(), Joi.array().items(Joi.string())).optional(),
  confirmationPhrase: Joi.string().required(),
  backupVerified: Joi.boolean().default(false),
  backupReference: Joi.string().allow('', null).optional(),
  idempotencyKey: Joi.string().max(120).optional(),
});

module.exports = {
  previewResetSchema,
  executeResetSchema,
};
