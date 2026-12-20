const Joi = require('joi');

const updateGeneralSchema = Joi.object({
  storeName: Joi.string().min(2).max(120).optional(),
  legalBusinessName: Joi.string().min(2).max(160).optional(),
  description: Joi.string().allow('', null).max(1000).optional(),
  businessEmail: Joi.string().email().optional(),
  businessPhone: Joi.string().min(6).max(30).optional(),
  alternatePhone: Joi.string().allow('', null).max(30).optional(),
  websiteUrl: Joi.string().uri().allow('', null).optional(),
  addressLine1: Joi.string().allow('', null).max(200).optional(),
  addressLine2: Joi.string().allow('', null).max(200).optional(),
  country: Joi.string().min(2).max(80).optional(),
  state: Joi.string().allow('', null).max(80).optional(),
  city: Joi.string().allow('', null).max(80).optional(),
  district: Joi.string().allow('', null).max(80).optional(),
  pincode: Joi.string().allow('', null).max(20).optional(),
  gstin: Joi.string().allow('', null).max(20).optional(),
  registeredAddress: Joi.string().allow('', null).max(500).optional(),
  currency: Joi.string().min(3).max(10).optional(),
  currencySymbol: Joi.string().min(1).max(10).optional(),
  timezone: Joi.string().min(2).max(80).optional(),
  dateFormat: Joi.string().min(2).max(30).optional(),
  timeFormat: Joi.string().valid('12h', '24h').optional(),
  defaultLanguage: Joi.string().min(2).max(20).optional(),
  storeStatus: Joi.string().valid('ACTIVE', 'PAUSED').optional(),
  maintenanceMode: Joi.boolean().optional(),
  displayContactInfo: Joi.boolean().optional(),
  allowCustomerRegistration: Joi.boolean().optional(),
  defaultOrderStatus: Joi.string().valid('PENDING', 'CONFIRMED').optional(),
  enableGuestCheckout: Joi.boolean().optional(),
});

module.exports = { updateGeneralSchema };
