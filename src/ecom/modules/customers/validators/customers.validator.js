const Joi = require('joi');

const addressSchema = Joi.object({
  label: Joi.string().max(40).default('Home'),
  recipientName: Joi.string().max(120).allow('', null).optional(),
  phone: Joi.string().max(30).allow('', null).optional(),
  line1: Joi.string().min(3).max(200).required(),
  line2: Joi.string().allow('', null).optional(),
  landmark: Joi.string().max(120).allow('', null).optional(),
  deliveryInstructions: Joi.string().max(300).allow('', null).optional(),
  city: Joi.string().min(2).max(80).required(),
  state: Joi.string().min(2).max(80).required(),
  postalCode: Joi.string().min(4).max(20).required(),
  country: Joi.string().default('India'),
  isDefault: Joi.boolean().default(false),
  isDefaultBilling: Joi.boolean().default(false),
});

const updateAddressSchema = Joi.object({
  label: Joi.string().max(40).optional(),
  recipientName: Joi.string().max(120).allow('', null).optional(),
  phone: Joi.string().max(30).allow('', null).optional(),
  line1: Joi.string().min(3).max(200).optional(),
  line2: Joi.string().allow('', null).optional(),
  landmark: Joi.string().max(120).allow('', null).optional(),
  deliveryInstructions: Joi.string().max(300).allow('', null).optional(),
  city: Joi.string().min(2).max(80).optional(),
  state: Joi.string().min(2).max(80).optional(),
  postalCode: Joi.string().min(4).max(20).optional(),
  country: Joi.string().optional(),
  isDefault: Joi.boolean().optional(),
  isDefaultBilling: Joi.boolean().optional(),
});

const updateMyProfileSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(120).optional(),
  email: Joi.string().trim().email().optional(),
  phone: Joi.string().trim().min(6).max(25).optional(),
  profileImage: Joi.string().max(500).allow('', null).optional(),
  dateOfBirth: Joi.date().iso().allow(null, '').optional(),
  communicationPreferences: Joi.object().optional(),
});

const updateCustomerSchema = Joi.object({
  fullName: Joi.string().trim().min(2).max(120).optional(),
  email: Joi.string().email().allow('', null).optional(),
  phone: Joi.string().trim().min(6).max(25).optional(),
  notes: Joi.string().max(1000).allow('', null).optional(),
  customerCode: Joi.string().trim().max(60).allow('', null).optional(),
});

const customerStatusSchema = Joi.object({
  isActive: Joi.boolean().required(),
  reason: Joi.string().trim().max(500).allow('', null).optional(),
});

module.exports = {
  addressSchema,
  updateAddressSchema,
  updateMyProfileSchema,
  updateCustomerSchema,
  customerStatusSchema,
};
