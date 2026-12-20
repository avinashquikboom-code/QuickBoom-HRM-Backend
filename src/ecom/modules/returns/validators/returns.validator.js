const Joi = require('joi');
const { RETURN_STATUSES } = require('../constants/returns.constants');

const updateStatusSchema = Joi.object({
  status: Joi.string().valid(...RETURN_STATUSES).required(),
  adminNotes: Joi.string().allow('', null).max(1000).optional(),
  note: Joi.string().allow('', null).max(500).optional(),
});

const actionNoteSchema = Joi.object({
  adminNotes: Joi.string().allow('', null).max(1000).optional(),
  note: Joi.string().allow('', null).max(500).optional(),
  pickupScheduledAt: Joi.date().iso().optional(),
  refundAmount: Joi.number().min(0).optional(),
});

module.exports = {
  updateStatusSchema,
  actionNoteSchema,
};
