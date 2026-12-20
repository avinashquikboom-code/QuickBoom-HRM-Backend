const express = require('express');
const { authenticate, optionalAuth } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/offers.controller');
const validators = require('../validators/offers.validator');

const router = express.Router();
const ADMIN_ROLES = [ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.STORE_MANAGER, 'MARKETING_MANAGER'];

router.get('/', optionalAuth, controller.list);
router.post('/validate', optionalAuth, validate(validators.validateOfferSchema), controller.validateOffer);
router.post('/redeem', authenticate, validate(validators.redeemOfferSchema), controller.redeem);

router.get('/stats', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.view'), controller.stats);
router.post('/', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.create'), validate(validators.createOfferSchema), controller.create);
router.get('/:id', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.view'), controller.detail);
router.put('/:id', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.update'), validate(validators.updateOfferSchema), controller.update);
router.patch('/:id/status', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.update'), validate(validators.statusSchema), controller.updateStatus);
router.post('/:id/duplicate', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.create'), controller.duplicate);
router.delete('/:id', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.update'), controller.remove);
router.get('/:id/redemptions', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.view'), controller.redemptions);
router.get('/:id/analytics', authenticate, requireRoles(...ADMIN_ROLES), requirePermissions('coupons.view'), controller.analytics);

module.exports = router;
