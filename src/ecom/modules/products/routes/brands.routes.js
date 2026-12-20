const express = require('express');
const Joi = require('joi');
const { prisma } = require('../../../common/config/database');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const AppError = require('../../../common/utils/appError');
const { ROLES } = require('../../../common/constants/roles');

const brandSchema = Joi.object({
  name: Joi.string().min(2).max(120).required(),
  slug: Joi.string().min(2).max(140).required(),
  logoUrl: Joi.string().allow('', null).optional(),
  description: Joi.string().allow('', null).optional(),
  isActive: Joi.boolean().default(true),
});

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const data = await prisma.brand.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } });
    return apiResponse.success(res, { message: 'Brands retrieved', data });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const data = await prisma.brand.findFirst({ where: { id: req.params.id, deletedAt: null } });
    if (!data) throw new AppError('Brand not found', 404);
    return apiResponse.success(res, { message: 'Brand retrieved', data });
  })
);

router.post(
  '/',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(brandSchema),
  asyncHandler(async (req, res) => {
    const data = await prisma.brand.create({ data: req.body });
    return apiResponse.created(res, { message: 'Brand created', data });
  })
);

router.patch(
  '/:id',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  asyncHandler(async (req, res) => {
    const data = await prisma.brand.update({ where: { id: req.params.id }, data: req.body });
    return apiResponse.success(res, { message: 'Brand updated', data });
  })
);

router.delete(
  '/:id',
  authenticate,
  requireRoles(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    await prisma.brand.update({ where: { id: req.params.id }, data: { deletedAt: new Date(), isActive: false } });
    return apiResponse.success(res, { message: 'Brand deleted' });
  })
);

module.exports = router;
