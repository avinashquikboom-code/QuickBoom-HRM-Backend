const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const upload = require('../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/admin.products.controller');
const attributesRoutes = require('./attributes.routes');
const variantsRoutes = require('./variants.routes');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.PRODUCT_MANAGER, ROLES.STORE_MANAGER));

router.use('/attributes', attributesRoutes);

router.get('/stats', requirePermissions('products.view'), controller.stats);
router.get('/export', requirePermissions('products.view'), controller.exportCsv);
router.get('/barcode/:barcode', requirePermissions('products.view'), controller.lookupBarcode);

router.get('/', requirePermissions('products.view'), controller.list);
router.post('/', requirePermissions('products.create'), controller.create);
router.post('/bulk-archive', requirePermissions('products.delete'), controller.bulkArchive);
router.post('/bulk-update', requirePermissions('products.update'), controller.bulkUpdate);

router.get('/:id', requirePermissions('products.view'), controller.detail);
router.put('/:id', requirePermissions('products.update'), controller.update);
router.patch('/:id/status', requirePermissions('products.update'), controller.updateStatus);
router.delete('/:id', requirePermissions('products.delete'), controller.remove);
router.post('/:id/duplicate', requirePermissions('products.create'), controller.duplicate);

router.get('/:id/images', requirePermissions('products.view'), controller.listImages);
router.post('/:id/images', requirePermissions('products.update'), upload.single('file'), controller.uploadImage);
router.patch('/:id/images/reorder', requirePermissions('products.update'), controller.reorderImages);
router.patch('/:id/images/:imageId/primary', requirePermissions('products.update'), controller.setPrimaryImage);
router.patch('/:id/images/:imageId', requirePermissions('products.update'), upload.single('file'), controller.updateImage);
router.delete('/:id/images/:imageId', requirePermissions('products.update'), controller.deleteImage);
router.post('/:id/barcodes', requirePermissions('products.update'), controller.assignBarcode);

router.use('/:id/variants', variantsRoutes);

module.exports = router;
