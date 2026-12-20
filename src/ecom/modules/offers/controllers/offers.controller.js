const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const { ROLES } = require('../../../common/constants/roles');
const offersService = require('../services/offers.service');
const offersRepo = require('../repositories/offers.repository');

const ADMIN_VIEW_ROLES = new Set([ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.STORE_MANAGER, 'MARKETING_MANAGER']);

const list = asyncHandler(async (req, res) => {
  const isAdminQuery =
    req.user &&
    ADMIN_VIEW_ROLES.has(req.user.role) &&
    (req.query.scope === 'admin' ||
      req.query.page !== undefined ||
      req.query.status !== undefined ||
      req.query.search !== undefined ||
      req.query.type !== undefined ||
      req.query.channel !== undefined);

  if (isAdminQuery) {
    const { items, meta } = await offersService.listAdminCoupons(req.query);
    return apiResponse.success(res, { message: 'Coupons retrieved', data: items, meta });
  }

  const data = await offersRepo.listActiveOffers();
  return apiResponse.success(res, { message: 'Active offers retrieved', data });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await offersService.getCouponStats();
  return apiResponse.success(res, { message: 'Coupon statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await offersService.getCouponById(req.params.id);
  return apiResponse.success(res, { message: 'Coupon retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await offersService.createCoupon(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Coupon created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await offersService.updateCoupon(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Coupon updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await offersService.updateCouponStatus(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Coupon status updated', data });
});

const duplicate = asyncHandler(async (req, res) => {
  const data = await offersService.duplicateCoupon(req.params.id, req.user?.id);
  return apiResponse.created(res, { message: 'Coupon duplicated', data });
});

const remove = asyncHandler(async (req, res) => {
  await offersService.deleteCoupon(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Coupon deleted' });
});

const redemptions = asyncHandler(async (req, res) => {
  const { items, meta } = await offersService.getCouponRedemptions(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Coupon redemptions retrieved', data: items, meta });
});

const analytics = asyncHandler(async (req, res) => {
  const data = await offersService.getCouponAnalytics(req.params.id);
  return apiResponse.success(res, { message: 'Coupon analytics retrieved', data });
});

const validateOffer = asyncHandler(async (req, res) => {
  const code = req.body.code || req.body.couponCode;
  const subtotal = req.body.cartSubtotal !== undefined ? req.body.cartSubtotal : (req.body.subtotal ?? 0);
  const items = req.body.cartItems || req.body.items || [];
  const channel = req.body.channel || 'ECOM_WEB';

  const result = await offersService.evaluateOffer({
    couponCode: code,
    items,
    subtotal,
    customerId: req.user?.customerId || null,
    channel,
  });
  return apiResponse.success(res, { message: 'Offer validated', data: result });
});

const redeem = asyncHandler(async (req, res) => {
  const data = await offersService.redeemCoupon({
    code: req.body.code,
    orderId: req.body.orderId,
    cartSubtotal: req.body.cartSubtotal,
    cartItems: req.body.cartItems || [],
    customerId: req.user?.customerId || null,
    channel: req.body.channel || 'ECOM_WEB',
  });
  return apiResponse.success(res, { message: 'Coupon redeemed', data });
});

module.exports = {
  list,
  stats,
  detail,
  create,
  update,
  updateStatus,
  duplicate,
  remove,
  redemptions,
  analytics,
  validateOffer,
  redeem,
};
