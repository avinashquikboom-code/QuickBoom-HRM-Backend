const Joi = require('joi');

const createUserSchema = Joi.object({
  email: Joi.string().email().required(),
  phone: Joi.string().min(8).max(20).allow('', null).optional(),
  fullName: Joi.string().min(2).max(120).required(),
  password: Joi.string().min(6).max(100).allow('', null).optional(),
  roleCode: Joi.string().required(),
  department: Joi.string().max(80).allow('', null).optional(),
  avatarUrl: Joi.string().max(500).allow('', null).optional(),
  isActive: Joi.boolean().default(true),
});

const updateUserSchema = Joi.object({
  fullName: Joi.string().min(2).max(120).optional(),
  phone: Joi.string().min(8).max(20).allow(null, '').optional(),
  roleCode: Joi.string().optional(),
  department: Joi.string().max(80).allow('', null).optional(),
  avatarUrl: Joi.string().max(500).allow('', null).optional(),
  isActive: Joi.boolean().optional(),
});

const userStatusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

const createRoleSchema = Joi.object({
  code: Joi.string().min(2).max(60).uppercase().required(),
  name: Joi.string().min(2).max(100).required(),
  description: Joi.string().max(300).allow('', null).optional(),
  permissionIds: Joi.array().items(Joi.string().uuid()).default([]),
  duplicateFromRoleId: Joi.string().uuid().allow(null).optional(),
});

const updateRoleSchema = Joi.object({
  name: Joi.string().min(2).max(100).optional(),
  description: Joi.string().max(300).allow('', null).optional(),
  isActive: Joi.boolean().optional(),
});

const assignPermissionsSchema = Joi.object({
  permissionIds: Joi.array().items(Joi.string().uuid()).required(),
});

module.exports = {
  createUserSchema,
  updateUserSchema,
  userStatusSchema,
  createRoleSchema,
  updateRoleSchema,
  assignPermissionsSchema,
};
