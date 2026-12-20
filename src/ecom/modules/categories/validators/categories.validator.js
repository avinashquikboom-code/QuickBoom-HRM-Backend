const Joi = require('joi');

const createCategorySchema = Joi.object({
  name: Joi.string().min(2).max(120).required(),
  slug: Joi.string().min(2).max(140).optional(),
  description: Joi.string().allow('', null).max(1000).optional(),
  imageUrl: Joi.string().allow('', null).optional(),
  bannerUrl: Joi.string().allow('', null).optional(),
  parentId: Joi.string().uuid().allow(null, '').optional(),
  displayOrder: Joi.number().integer().min(0).default(0),
  isActive: Joi.boolean().default(true),
  isFeatured: Joi.boolean().default(false),
  showOnWebsite: Joi.boolean().default(true),
  showOnCustomerApp: Joi.boolean().default(true),
});

const updateCategorySchema = createCategorySchema.fork(['name'], (s) => s.optional());

const statusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

const orderSchema = Joi.object({
  displayOrder: Joi.number().integer().min(0).required(),
});

module.exports = {
  createCategorySchema,
  updateCategorySchema,
  statusSchema,
  orderSchema,
};
