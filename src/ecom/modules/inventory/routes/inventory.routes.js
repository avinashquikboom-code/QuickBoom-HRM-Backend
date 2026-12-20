const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/inventory.controller');
const validators = require('../validators/inventory.validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER, ROLES.POS_OPERATOR));

router.get('/', controller.getInventory);
router.get('/warehouses', controller.listWarehouses);
router.post('/warehouses', requireRoles(ROLES.ADMIN), validate(validators.createWarehouseSchema), controller.createWarehouse);
router.get('/movements', controller.getMovements);
router.post('/stock-in', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.stockMutationSchema), controller.stockIn);
router.post('/stock-out', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.stockMutationSchema), controller.stockOut);
router.post('/adjust', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.stockAdjustmentSchema), controller.adjust);
router.post('/transfer', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.stockTransferSchema), controller.transfer);

module.exports = router;
