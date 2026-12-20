const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/shipping.controller');
const validators = require('../validators/shipping.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

router.get('/zones', requirePermissions('store_settings.view'), controller.listZones);
router.get('/zones/:id', requirePermissions('store_settings.view'), controller.getZone);
router.post(
  '/zones',
  requirePermissions('store_settings.manage'),
  validate(validators.zoneSchema),
  controller.createZone
);
router.put(
  '/zones/:id',
  requirePermissions('store_settings.manage'),
  validate(validators.updateZoneSchema),
  controller.updateZone
);
router.patch(
  '/zones/:id/status',
  requirePermissions('store_settings.manage'),
  validate(validators.zoneStatusSchema),
  controller.toggleZoneStatus
);
router.delete('/zones/:id', requirePermissions('store_settings.manage'), controller.deleteZone);

router.get('/methods', requirePermissions('store_settings.view'), controller.listMethods);
router.post(
  '/methods',
  requirePermissions('store_settings.manage'),
  validate(validators.shippingMethodSchema),
  controller.createMethod
);
router.put(
  '/methods/:id',
  requirePermissions('store_settings.manage'),
  validate(validators.updateMethodSchema),
  controller.updateMethod
);

router.get('/courier-partners', requirePermissions('store_settings.view'), controller.listCouriers);
router.put(
  '/courier-partners/:id',
  requirePermissions('store_settings.manage'),
  validate(validators.updateCourierSchema),
  controller.updateCourier
);

router.post(
  '/calculate',
  requirePermissions('store_settings.view'),
  validate(validators.calculateShippingSchema),
  controller.calculate
);

module.exports = router;
