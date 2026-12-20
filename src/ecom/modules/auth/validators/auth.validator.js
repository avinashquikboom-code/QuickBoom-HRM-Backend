const Joi = require('joi');

const registerSchema = Joi.object({
  email: Joi.string().trim().email().required(),
  phone: Joi.string().trim().min(8).max(20).allow('', null).optional(),
  fullName: Joi.string().trim().min(2).max(120).optional(),
  name: Joi.string().trim().min(2).max(120).optional(),
  password: Joi.string().min(6).max(100).required(),
  roleCode: Joi.string().valid('CUSTOMER').default('CUSTOMER'),
  deviceName: Joi.string().max(120).optional(),
  deviceId: Joi.string().max(120).optional(),
  fcmToken: Joi.string().max(512).optional(),
}).or('fullName', 'name');

const loginSchema = Joi.object({
  email: Joi.string().trim().email().optional(),
  phone: Joi.string().trim().min(6).max(25).optional(),
  identifier: Joi.string().trim().min(3).max(120).optional(),
  password: Joi.string().required(),
  deviceName: Joi.string().max(120).optional(),
  deviceId: Joi.string().max(120).optional(),
  fcmToken: Joi.string().max(512).optional(),
}).or('email', 'phone', 'identifier');

const refreshSchema = Joi.object({
  refreshToken: Joi.string().required(),
});

const forgotPasswordSchema = Joi.object({
  email: Joi.string().email().required(),
});

const resetPasswordSchema = Joi.object({
  token: Joi.string().required(),
  newPassword: Joi.string().min(6).max(100).required(),
});

module.exports = {
  registerSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
};
