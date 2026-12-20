const Joi = require('joi');

const OFFER_TYPES = [
  'PERCENTAGE',
  'FIXED',
  'COUPON',
  'BOGO',
  'BUY_X_GET_Y',
  'PRODUCT_SPECIFIC',
  'CATEGORY_SPECIFIC',
  'FREE_SHIPPING',
  'FLASH_SALE',
  'FIRST_ORDER',
  'BUNDLE',
];

const COUPON_STATUSES = ['DRAFT', 'SCHEDULED', 'ACTIVE', 'PAUSED', 'EXPIRED', 'ARCHIVED'];

const createOfferSchema = Joi.object({
  name: Joi.string().trim().min(2).max(160).required(),
  code: Joi.string().trim().uppercase().max(40).allow('', null).optional(),
  description: Joi.string().max(1000).allow('', null).optional(),
  internalNotes: Joi.string().max(1000).allow('', null).optional(),
  type: Joi.string().valid(...OFFER_TYPES).required(),
  status: Joi.string().valid(...COUPON_STATUSES).default('ACTIVE'),
  discountValue: Joi.number().min(0).default(0),
  maxDiscountAmount: Joi.number().min(0).allow(null).optional(),
  minOrderAmount: Joi.number().min(0).default(0),
  minItemQuantity: Joi.number().integer().min(0).default(0),
  buyQuantity: Joi.number().integer().min(1).allow(null).optional(),
  getQuantity: Joi.number().integer().min(1).allow(null).optional(),
  rewardDiscountPercent: Joi.number().min(0).max(100).default(100),
  targetProductIds: Joi.array().items(Joi.string()).default([]),
  targetCategoryIds: Joi.array().items(Joi.string()).default([]),
  targetBrandIds: Joi.array().items(Joi.string()).default([]),
  excludedProductIds: Joi.array().items(Joi.string()).default([]),
  excludedCategoryIds: Joi.array().items(Joi.string()).default([]),
  rewardProductIds: Joi.array().items(Joi.string()).default([]),
  firstOrderOnly: Joi.boolean().default(false),
  customerEligibility: Joi.string().valid('ALL', 'NEW', 'EXISTING', 'SPECIFIC').default('ALL'),
  targetCustomerIds: Joi.array().items(Joi.string()).default([]),
  channels: Joi.array().items(Joi.string().valid('ECOM_WEB', 'ECOM_APP', 'POS')).min(1).default(['ECOM_WEB', 'ECOM_APP', 'POS']),
  isStackable: Joi.boolean().default(false),
  oneTimeUse: Joi.boolean().default(false),
  usageLimit: Joi.number().integer().min(1).allow(null).optional(),
  perCustomerLimit: Joi.number().integer().min(1).allow(null).optional(),
  dailyUsageLimit: Joi.number().integer().min(1).allow(null).optional(),
  priority: Joi.number().integer().min(0).max(1000).default(0),
  timezone: Joi.string().max(80).default('Asia/Kolkata'),
  startsAt: Joi.date().iso().required(),
  endsAt: Joi.date().iso().required(),
  isActive: Joi.boolean().default(true),
});

const updateOfferSchema = createOfferSchema.fork(['name', 'type', 'startsAt', 'endsAt'], (s) => s.optional());

const statusSchema = Joi.object({
  status: Joi.string().valid(...COUPON_STATUSES).optional(),
  isActive: Joi.boolean().optional(),
});

const validateOfferSchema = Joi.object({
  code: Joi.string().trim().max(40).optional(),
  couponCode: Joi.string().trim().max(40).optional(),
  cartSubtotal: Joi.number().min(0).optional(),
  subtotal: Joi.number().min(0).optional(),
  channel: Joi.string().valid('ECOM_WEB', 'ECOM_APP', 'POS').default('ECOM_WEB'),
  cartItems: Joi.array().items(Joi.object()).optional(),
  items: Joi.array().items(Joi.object()).optional(),
});

const redeemOfferSchema = Joi.object({
  code: Joi.string().trim().max(40).required(),
  orderId: Joi.string().uuid().optional(),
  cartSubtotal: Joi.number().min(0).required(),
  channel: Joi.string().valid('ECOM_WEB', 'ECOM_APP', 'POS').default('ECOM_WEB'),
  cartItems: Joi.array().items(Joi.object()).default([]),
});

module.exports = {
  OFFER_TYPES,
  COUPON_STATUSES,
  createOfferSchema,
  updateOfferSchema,
  statusSchema,
  validateOfferSchema,
  redeemOfferSchema,
};
