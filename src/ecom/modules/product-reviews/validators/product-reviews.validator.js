const Joi = require('joi');
const { REVIEW_STATUSES } = require('../constants/product-reviews.constants');

const updateReviewStatusSchema = Joi.object({
  status: Joi.string().valid(...REVIEW_STATUSES).required(),
  adminNotes: Joi.string().allow('', null).max(1000).optional(),
  isFeatured: Joi.boolean().optional(),
});

const moderateActionSchema = Joi.object({
  adminNotes: Joi.string().allow('', null).max(1000).optional(),
  isFeatured: Joi.boolean().optional(),
});

module.exports = {
  updateReviewStatusSchema,
  moderateActionSchema,
};
