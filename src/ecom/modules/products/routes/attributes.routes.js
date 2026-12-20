const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/attributes.controller');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.PRODUCT_MANAGER));

router.get('/', requirePermissions('products.view'), controller.list);
router.post('/', requirePermissions('products.create'), controller.create);
router.get('/sizes', requirePermissions('products.view'), controller.listSizes);
router.post('/sizes', requirePermissions('products.create'), controller.createSize);
router.put('/sizes/:id', requirePermissions('products.update'), controller.updateValue);
router.delete('/sizes/:id', requirePermissions('products.delete'), controller.removeValue);

router.get('/colors', requirePermissions('products.view'), controller.listColors);
router.post('/colors', requirePermissions('products.create'), controller.createColor);
router.put('/colors/:id', requirePermissions('products.update'), controller.updateValue);
router.delete('/colors/:id', requirePermissions('products.delete'), controller.removeValue);

router.put('/:id', requirePermissions('products.update'), controller.update);
router.delete('/:id', requirePermissions('products.delete'), controller.remove);

module.exports = router;
