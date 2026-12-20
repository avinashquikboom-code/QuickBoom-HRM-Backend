const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/variants.controller');

const router = express.Router({ mergeParams: true });
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.PRODUCT_MANAGER));

router.get('/', requirePermissions('products.view'), controller.list);
router.post('/', requirePermissions('products.update'), controller.create);
router.put('/:variantId', requirePermissions('products.update'), controller.update);
router.delete('/:variantId', requirePermissions('products.delete'), controller.remove);

module.exports = router;
