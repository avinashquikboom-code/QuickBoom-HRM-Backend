const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/payments.controller');
const validators = require('../validators/payments.validator');

const paymentsRouter = express.Router();
paymentsRouter.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

paymentsRouter.get('/', requirePermissions('store_settings.view'), controller.getPayments);
paymentsRouter.put(
  '/',
  requirePermissions('store_settings.manage'),
  validate(validators.updateGatewaySchema),
  controller.updatePayments
);
paymentsRouter.put(
  '/methods/:methodId',
  requirePermissions('store_settings.manage'),
  validate(validators.updatePaymentMethodSchema),
  controller.updateMethod
);
paymentsRouter.post(
  '/gateways/:gatewayId/test',
  requirePermissions('store_settings.manage'),
  controller.testGateway
);

const gstRouter = express.Router();
gstRouter.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));
gstRouter.get('/', requirePermissions('store_settings.view'), controller.getGst);
gstRouter.put(
  '/',
  requirePermissions('store_settings.manage'),
  validate(validators.updateGstSchema),
  controller.updateGst
);

module.exports = {
  paymentsRouter,
  gstRouter,
};
