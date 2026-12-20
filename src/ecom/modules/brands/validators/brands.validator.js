const Joi = require('joi');

const createBrandSchema = Joi.object({
  name: Joi.string().min(2).max(120).required(),
  slug: Joi.string().min(2).max(140).optional(),
  description: Joi.string().allow('', null).max(1000).optional(),
  logoUrl: Joi.string().allow('', null).optional(),
  websiteUrl: Joi.string().uri().allow('', null).optional(),
  displayOrder: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true),
  showOnWebsite: Joi.boolean().default(true),
  showOnCustomerApp: Joi.boolean().default(true),
});

const updateBrandSchema = createBrandSchema.fork(['name'], (s) => s.optional());

const statusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

const orderSchema = Joi.object({
  displayOrder: Joi.number().integer().min(0).required(),
});

module.exports = {
  createBrandSchema,
  updateBrandSchema,
  statusSchema,
  orderSchema,
};
