const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const upload = require('../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/brands.controller');
const validators = require('../validators/brands.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.PRODUCT_MANAGER));

router.get('/', requirePermissions('categories.view'), controller.list);
router.get('/stats', requirePermissions('categories.view'), controller.stats);
router.get('/:id', requirePermissions('categories.view'), controller.detail);
router.post('/', requirePermissions('categories.create'), validate(validators.createBrandSchema), controller.create);
router.put('/:id', requirePermissions('categories.update'), validate(validators.updateBrandSchema), controller.update);
router.patch('/:id/status', requirePermissions('categories.update'), validate(validators.statusSchema), controller.updateStatus);
router.patch('/:id/order', requirePermissions('categories.update'), validate(validators.orderSchema), controller.updateOrder);
router.get('/:id/products', requirePermissions('categories.view'), controller.listProducts);
router.post('/:id/logo', requirePermissions('categories.update'), upload.single('file'), controller.uploadLogo);
router.delete('/:id/logo', requirePermissions('categories.update'), controller.removeLogo);
router.delete('/:id', requirePermissions('categories.delete'), controller.remove);

module.exports = router;
