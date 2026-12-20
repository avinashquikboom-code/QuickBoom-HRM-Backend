const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/inventory.controller');
const adjController = require('../controllers/adjustments.controller');
const adjustmentsRoutes = require('./adjustments.routes');
const transfersRoutes = require('./transfers.routes');
const movementsRoutes = require('./movements.routes');
const validators = require('../validators/inventory.validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER, ROLES.POS_OPERATOR));

// Sub-routers
router.use('/adjustments', adjustmentsRoutes);
router.use('/transfers', transfersRoutes);
router.use('/movements', movementsRoutes);

// Stock receipts
router.get('/receipts', requirePermissions('inventory.view'), adjController.listReceipts);
router.post('/receipts', requirePermissions('inventory.adjust'), validate(validators.createReceiptSchema), adjController.receiveStock);

// Warehouses
router.get('/warehouses', requirePermissions('inventory.view'), controller.listWarehouses);
router.post('/warehouses', requirePermissions('inventory.manage'), validate(validators.createWarehouseSchema), controller.createWarehouse);
router.patch('/warehouses/:id', requirePermissions('inventory.manage'), validate(validators.updateWarehouseSchema), controller.updateWarehouse);
router.patch('/warehouses/:id/status', requirePermissions('inventory.manage'), validate(validators.warehouseStatusSchema), controller.updateWarehouseStatus);
router.get('/warehouses/:warehouseId/stock', requirePermissions('inventory.view'), controller.getWarehouseStock);
router.get('/warehouses/:warehouseId/stats', requirePermissions('inventory.view'), controller.getWarehouseStats);

// Stats, exports, filtered views & barcode lookup
router.get('/stats', requirePermissions('inventory.view'), controller.getStats);
router.get('/export', requirePermissions('inventory.view'), controller.exportInventory);
router.get('/low-stock', requirePermissions('inventory.view'), controller.getLowStock);
router.get('/out-of-stock', requirePermissions('inventory.view'), controller.getOutOfStock);
router.get('/reserved', requirePermissions('inventory.view'), controller.getReservedStock);
router.get('/barcode/:barcode', requirePermissions('inventory.view'), controller.lookupBarcode);
router.get('/product/:productId', requirePermissions('inventory.view'), controller.getProductStock);
router.get('/variant/:variantId', requirePermissions('inventory.view'), controller.getVariantStock);

// Inventory listing & item detail/threshold
router.get('/', requirePermissions('inventory.view'), controller.getInventory);
router.patch('/:id/threshold', requirePermissions('inventory.adjust'), validate(validators.thresholdSchema), adjController.updateThreshold);
router.get('/:id', requirePermissions('inventory.view'), controller.getInventoryDetail);

module.exports = router;
