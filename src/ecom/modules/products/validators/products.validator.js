const Joi = require('joi');

const variantSchema = Joi.object({
  sku: Joi.string().min(2).max(80).required(),
  title: Joi.string().min(1).max(160).required(),
  size: Joi.string().allow('', null).optional(),
  color: Joi.string().allow('', null).optional(),
  ageGroup: Joi.string().allow('', null).optional(),
  mrp: Joi.number().min(0).required(),
  sellingPrice: Joi.number().min(0).required(),
  costPrice: Joi.number().min(0).default(0),
  images: Joi.array().items(Joi.string()).default([]),
  barcode: Joi.string().max(120).optional(),
});

const createProductSchema = Joi.object({
  name: Joi.string().min(2).max(200).required(),
  slug: Joi.string().min(2).max(220).required(),
  skuPrefix: Joi.string().allow('', null).optional(),
  description: Joi.string().allow('', null).optional(),
  categoryId: Joi.string().uuid().allow(null).optional(),
  brandId: Joi.string().uuid().allow(null).optional(),
  basePrice: Joi.number().min(0).required(),
  mrp: Joi.number().min(0).required(),
  taxRate: Joi.number().min(0).max(100).default(0),
  status: Joi.string().valid('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED').default('ACTIVE'),
  images: Joi.array().items(Joi.string()).default([]),
  tags: Joi.array().items(Joi.string()).default([]),
  variants: Joi.array().items(variantSchema).min(1).required(),
});

const updateProductSchema = Joi.object({
  name: Joi.string().min(2).max(200).optional(),
  description: Joi.string().allow('', null).optional(),
  categoryId: Joi.string().uuid().allow(null).optional(),
  brandId: Joi.string().uuid().allow(null).optional(),
  basePrice: Joi.number().min(0).optional(),
  mrp: Joi.number().min(0).optional(),
  taxRate: Joi.number().min(0).max(100).optional(),
  status: Joi.string().valid('DRAFT', 'ACTIVE', 'INACTIVE', 'ARCHIVED').optional(),
  images: Joi.array().items(Joi.string()).optional(),
  tags: Joi.array().items(Joi.string()).optional(),
});

module.exports = {
  createProductSchema,
  updateProductSchema,
};
