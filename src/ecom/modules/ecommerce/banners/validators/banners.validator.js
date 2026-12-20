const Joi = require('joi');

const BANNER_STATUSES = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'EXPIRED', 'ARCHIVED'];
const REDIRECT_TYPES = ['URL', 'CATEGORY', 'PRODUCT', 'CAMPAIGN', 'EXTERNAL'];

const createBannerSchema = Joi.object({
  title: Joi.string().trim().min(2).max(160).required(),
  subtitle: Joi.string().max(255).allow('', null).optional(),
  description: Joi.string().max(1000).allow('', null).optional(),
  internalName: Joi.string().max(120).allow('', null).optional(),
  imageUrl: Joi.string().max(1000).allow('', null).optional(),
  desktopImageUrl: Joi.string().max(1000).allow('', null).optional(),
  tabletImageUrl: Joi.string().max(1000).allow('', null).optional(),
  mobileImageUrl: Joi.string().max(1000).allow('', null).optional(),
  thumbnailUrl: Joi.string().max(1000).allow('', null).optional(),
  ctaText: Joi.string().max(80).allow('', null).optional(),
  linkUrl: Joi.string().max(1000).allow('', null).optional(),
  redirectUrl: Joi.string().max(1000).allow('', null).optional(),
  redirectType: Joi.string().valid(...REDIRECT_TYPES).default('URL'),
  redirectReferenceId: Joi.string().max(120).allow('', null).optional(),
  placement: Joi.string().max(80).default('HOME_HERO'),
  status: Joi.string().valid(...BANNER_STATUSES).default('PUBLISHED'),
  priority: Joi.number().integer().min(0).max(10000).default(0),
  startsAt: Joi.date().iso().allow('', null).optional(),
  endsAt: Joi.date().iso().allow('', null).optional(),
  timezone: Joi.string().max(80).default('Asia/Kolkata'),
  websiteVisible: Joi.boolean().default(true),
  appVisible: Joi.boolean().default(true),
  autoPublish: Joi.boolean().default(true),
  autoExpire: Joi.boolean().default(true),
  isActive: Joi.boolean().default(true),
});

const updateBannerSchema = createBannerSchema.fork(['title'], (s) => s.optional());

const statusSchema = Joi.object({
  status: Joi.string().valid(...BANNER_STATUSES).optional(),
  isActive: Joi.boolean().optional(),
});

const reorderSchema = Joi.object({
  bannerIds: Joi.array().items(Joi.string().uuid()).min(1).required(),
});

module.exports = {
  BANNER_STATUSES,
  REDIRECT_TYPES,
  createBannerSchema,
  updateBannerSchema,
  statusSchema,
  reorderSchema,
};
