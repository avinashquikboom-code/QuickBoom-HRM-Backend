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

const categorySchema = Joi.object({
  name: Joi.string().min(2).max(120).required(),
  slug: Joi.string().min(2).max(140).required(),
  description: Joi.string().allow('', null).optional(),
  imageUrl: Joi.string().allow('', null).optional(),
  parentId: Joi.string().uuid().allow(null).optional(),
  isActive: Joi.boolean().default(true),
});

const router = express.Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const data = await prisma.category.findMany({
      where: { deletedAt: null },
      orderBy: { name: 'asc' },
      include: { children: { where: { deletedAt: null } } },
    });
    return apiResponse.success(res, { message: 'Categories retrieved', data });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const data = await prisma.category.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: { children: true, products: { where: { deletedAt: null }, take: 20 } },
    });
    if (!data) throw new AppError('Category not found', 404);
    return apiResponse.success(res, { message: 'Category retrieved', data });
  })
);

router.post(
  '/',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(categorySchema),
  asyncHandler(async (req, res) => {
    const data = await prisma.category.create({ data: req.body });
    return apiResponse.created(res, { message: 'Category created', data });
  })
);

router.patch(
  '/:id',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  asyncHandler(async (req, res) => {
    const data = await prisma.category.update({ where: { id: req.params.id }, data: req.body });
    return apiResponse.success(res, { message: 'Category updated', data });
  })
);

router.delete(
  '/:id',
  authenticate,
  requireRoles(ROLES.ADMIN),
  asyncHandler(async (req, res) => {
    await prisma.category.update({ where: { id: req.params.id }, data: { deletedAt: new Date(), isActive: false } });
    return apiResponse.success(res, { message: 'Category deleted' });
  })
);

module.exports = router;
