const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/customers.controller');
const validators = require('../validators/customers.validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER, ROLES.POS_OPERATOR));

router.get('/stats', requirePermissions('customers.view'), controller.stats);
router.get('/export', requirePermissions('customers.export'), controller.exportCsv);
router.get('/', requirePermissions('customers.view'), controller.list);

router.get('/:id', requirePermissions('customers.view'), controller.detail);
router.put('/:id', requirePermissions('customers.update'), validate(validators.updateCustomerSchema), controller.update);
router.patch('/:id/status', requirePermissions('customers.update'), validate(validators.customerStatusSchema), controller.updateStatus);
router.get('/:id/addresses', requirePermissions('customers.view'), controller.addresses);
router.get('/:id/orders', requirePermissions('customers.view'), controller.orders);
router.get('/:id/purchase-history', requirePermissions('customers.view'), controller.purchaseHistory);
router.get('/:id/loyalty', requirePermissions('customers.view'), controller.loyalty);
router.get('/:id/loyalty/transactions', requirePermissions('customers.view'), controller.loyaltyTransactions);
router.get('/:id/activity', requirePermissions('customers.view'), controller.activity);

module.exports = router;
