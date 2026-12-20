const express = require('express');
const Joi = require('joi');
const { prisma } = require('../../../common/config/database');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const AppError = require('../../../common/utils/appError');

const reviewSchema = Joi.object({
  productId: Joi.string().uuid().required(),
  rating: Joi.number().integer().min(1).max(5).required(),
  title: Joi.string().max(140).allow('', null).optional(),
  comment: Joi.string().max(1000).allow('', null).optional(),
});

const returnSchema = Joi.object({
  orderId: Joi.string().uuid().required(),
  reason: Joi.string().min(5).max(500).required(),
});

const reviewsRouter = express.Router();
reviewsRouter.get(
  '/product/:productId',
  asyncHandler(async (req, res) => {
    const data = await prisma.review.findMany({
      where: { productId: req.params.productId, status: 'APPROVED' },
      orderBy: { createdAt: 'desc' },
    });
    return apiResponse.success(res, { message: 'Approved reviews retrieved', data });
  })
);
reviewsRouter.post(
  '/',
  authenticate,
  validate(reviewSchema),
  asyncHandler(async (req, res) => {
    const data = await prisma.review.create({
      data: {
        ...req.body,
        customerId: req.user.customerId || null,
        authorName: req.user.fullName || 'Hopkid Customer',
      },
    });
    return apiResponse.created(res, { message: 'Review submitted for moderation', data });
  })
);

const wishlistRouter = express.Router();
wishlistRouter.use(authenticate);
wishlistRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    if (!req.user.customerId) throw new AppError('Customer profile required', 400);
    const data = await prisma.wishlistItem.findMany({
      where: { customerId: req.user.customerId },
      include: { product: { include: { variants: { take: 1 } } } },
    });
    return apiResponse.success(res, { message: 'Wishlist retrieved', data });
  })
);
wishlistRouter.post(
  '/merge',
  asyncHandler(async (req, res) => {
    if (!req.user.customerId) throw new AppError('Customer profile required', 400);
    const productIds = Array.isArray(req.body?.productIds)
      ? Array.from(new Set(req.body.productIds.filter((id) => typeof id === 'string' && id.trim())))
      : [];
    for (const productId of productIds) {
      await prisma.wishlistItem
        .upsert({
          where: { customerId_productId: { customerId: req.user.customerId, productId } },
          update: {},
          create: { customerId: req.user.customerId, productId },
        })
        .catch(() => {});
    }
    const data = await prisma.wishlistItem.findMany({
      where: { customerId: req.user.customerId },
      include: { product: { include: { variants: { take: 1 } } } },
    });
    return apiResponse.success(res, { message: 'Wishlist merged', data });
  })
);
wishlistRouter.post(
  '/:productId',
  asyncHandler(async (req, res) => {
    if (!req.user.customerId) throw new AppError('Customer profile required', 400);
    const data = await prisma.wishlistItem.upsert({
      where: { customerId_productId: { customerId: req.user.customerId, productId: req.params.productId } },
      update: {},
      create: { customerId: req.user.customerId, productId: req.params.productId },
    });
    return apiResponse.created(res, { message: 'Added to wishlist', data });
  })
);
wishlistRouter.delete(
  '/:productId',
  asyncHandler(async (req, res) => {
    if (!req.user.customerId) throw new AppError('Customer profile required', 400);
    await prisma.wishlistItem.deleteMany({
      where: { customerId: req.user.customerId, productId: req.params.productId },
    });
    return apiResponse.success(res, { message: 'Removed from wishlist' });
  })
);

const returnsRouter = express.Router();
returnsRouter.use(authenticate);
returnsRouter.post(
  '/',
  validate(returnSchema),
  asyncHandler(async (req, res) => {
    const data = await prisma.returnRequest.create({
      data: {
        orderId: req.body.orderId,
        customerId: req.user.customerId || null,
        reason: req.body.reason,
      },
    });
    return apiResponse.created(res, { message: 'Return request submitted', data });
  })
);

module.exports = { reviewsRouter, wishlistRouter, returnsRouter };
