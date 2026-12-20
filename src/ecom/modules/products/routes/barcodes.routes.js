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

const createBarcodeSchema = Joi.object({
  code: Joi.string().min(3).max(120).required(),
  format: Joi.string().valid('CODE128', 'EAN13', 'QR', 'UPC').default('CODE128'),
  variantId: Joi.string().uuid().required(),
  isPrimary: Joi.boolean().default(true),
  metadata: Joi.object().default({}),
});

const router = express.Router();

router.get(
  '/lookup/:code',
  authenticate,
  asyncHandler(async (req, res) => {
    const record = await prisma.barcode.findFirst({
      where: { code: req.params.code, isActive: true },
      include: {
        variant: {
          include: {
            product: { select: { id: true, name: true, slug: true, taxRate: true, status: true } },
            inventory: { include: { warehouse: { select: { id: true, code: true, name: true } } } },
          },
        },
      },
    });
    if (!record) throw new AppError('Barcode not found', 404);
    return apiResponse.success(res, { message: 'Barcode resolved', data: record });
  })
);

router.post(
  '/validate',
  authenticate,
  asyncHandler(async (req, res) => {
    const code = String(req.body?.code || '').trim();
    const existing = code ? await prisma.barcode.findUnique({ where: { code } }) : null;
    return apiResponse.success(res, {
      message: 'Barcode validation result',
      data: { code, validFormat: code.length >= 3, isAssigned: Boolean(existing) },
    });
  })
);

router.post(
  '/generate',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  asyncHandler(async (req, res) => {
    const prefix = String(req.body?.prefix || 'HK').toUpperCase();
    const code = `${prefix}${Date.now()}${Math.floor(100 + Math.random() * 900)}`;
    return apiResponse.success(res, {
      message: 'Generated candidate barcode (ready for mapping)',
      data: { code, format: req.body?.format || 'CODE128' },
    });
  })
);

router.post(
  '/',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(createBarcodeSchema),
  asyncHandler(async (req, res) => {
    const data = await prisma.barcode.create({ data: req.body });
    return apiResponse.created(res, { message: 'Barcode mapped to variant', data });
  })
);

module.exports = router;
