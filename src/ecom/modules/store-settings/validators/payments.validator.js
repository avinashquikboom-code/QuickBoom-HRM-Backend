const Joi = require('joi');

const updateGatewaySchema = Joi.object({
  gatewayCode: Joi.string().default('razorpay'),
  isEnabled: Joi.boolean().optional(),
  mode: Joi.string().valid('test', 'live').optional(),
  publicKey: Joi.string().allow('', null).optional(),
  secretKey: Joi.string().allow('', null).optional(),
  webhookSecret: Joi.string().allow('', null).optional(),
});

const updatePaymentMethodSchema = Joi.object({
  displayName: Joi.string().min(2).max(100).optional(),
  description: Joi.string().allow('', null).max(300).optional(),
  isEnabled: Joi.boolean().optional(),
  displayOrder: Joi.number().integer().min(0).optional(),
  minOrderAmount: Joi.number().min(0).allow(null).optional(),
  maxOrderAmount: Joi.number().min(0).allow(null).optional(),
});

const updateGstSchema = Joi.object({
  enableGst: Joi.boolean().optional(),
  gstin: Joi.string().allow('', null).max(20).optional(),
  legalName: Joi.string().min(2).max(160).optional(),
  businessAddress: Joi.string().allow('', null).max(500).optional(),
  stateCode: Joi.string().min(2).max(5).optional(),
  taxCalculationMode: Joi.string().valid('ORIGIN_BASED', 'DESTINATION_BASED').optional(),
  pricingMode: Joi.string().valid('TAX_EXCLUSIVE', 'TAX_INCLUSIVE').optional(),
  invoicePrefix: Joi.string().min(1).max(20).optional(),
  nextInvoiceNumber: Joi.number().integer().min(1).optional(),
  invoiceLogoUrl: Joi.string().allow('', null).optional(),
  showGstin: Joi.boolean().optional(),
  showHsnSac: Joi.boolean().optional(),
  showTaxBreakdown: Joi.boolean().optional(),
  invoiceFooter: Joi.string().allow('', null).max(500).optional(),
  termsAndConditions: Joi.string().allow('', null).max(2000).optional(),
});

module.exports = {
  updateGatewaySchema,
  updatePaymentMethodSchema,
  updateGstSchema,
};
