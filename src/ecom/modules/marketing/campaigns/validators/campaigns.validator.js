const Joi = require('joi');

const CAMPAIGN_TYPES = [
  'HOMEPAGE_BANNER',
  'PROMOTIONAL',
  'SEASONAL',
  'FESTIVAL',
  'PRODUCT_PROMOTION',
  'CATEGORY_PROMOTION',
  'COLLECTION_PROMOTION',
];

const DESTINATION_TYPES = [
  'WEBSITE_URL',
  'INTERNAL_WEBSITE_PAGE',
  'FLUTTER_APP_SCREEN',
  'PRODUCT',
  'CATEGORY',
  'COLLECTION',
];

const assetSchema = Joi.object({
  platform: Joi.string().valid('WEBSITE', 'FLUTTER_APP', 'BOTH').default('BOTH'),
  deviceType: Joi.string().valid('DESKTOP', 'MOBILE', 'APP').default('DESKTOP'),
  imageUrl: Joi.string().max(1000).required(),
  storageKey: Joi.string().max(500).allow('', null).optional(),
  fileName: Joi.string().max(255).allow('', null).optional(),
  mimeType: Joi.string().max(120).allow('', null).optional(),
  fileSize: Joi.number().integer().min(0).allow(null).optional(),
  displayOrder: Joi.number().integer().min(0).default(0),
});

const createCampaignSchema = Joi.object({
  name: Joi.string().trim().min(2).max(160).required(),
  description: Joi.string().max(1000).allow('', null).optional(),
  campaignCode: Joi.string().trim().max(80).allow('', null).optional(),
  campaignType: Joi.string().valid(...CAMPAIGN_TYPES).default('PROMOTIONAL'),
  destinationType: Joi.string().valid(...DESTINATION_TYPES).default('WEBSITE_URL'),
  destinationUrl: Joi.string().max(1000).allow('', null).optional(),
  internalRoute: Joi.string().max(300).allow('', null).optional(),
  targetProductId: Joi.string().uuid().allow('', null).optional(),
  targetCategoryId: Joi.string().uuid().allow('', null).optional(),
  targetCollection: Joi.string().max(120).allow('', null).optional(),
  startAt: Joi.date().iso().allow('', null).optional(),
  endAt: Joi.date().iso().allow('', null).optional(),
  timezone: Joi.string().max(80).default('Asia/Kolkata'),
  priority: Joi.number().integer().min(0).max(1000).default(0),
  displayOrder: Joi.number().integer().min(0).max(1000).default(0),
  isFeatured: Joi.boolean().default(false),
  status: Joi.string().valid('DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED').default('DRAFT'),
  platforms: Joi.array().items(Joi.string().valid('WEBSITE', 'FLUTTER_APP', 'BOTH')).min(1).default(['BOTH']),
  audienceType: Joi.string().max(80).default('ALL_CUSTOMERS'),
  audienceConditions: Joi.object().default({}),
  assets: Joi.array().items(assetSchema).default([]),
});

const updateCampaignSchema = createCampaignSchema.fork(['name'], (schema) => schema.optional());

module.exports = {
  CAMPAIGN_TYPES,
  DESTINATION_TYPES,
  createCampaignSchema,
  updateCampaignSchema,
};
