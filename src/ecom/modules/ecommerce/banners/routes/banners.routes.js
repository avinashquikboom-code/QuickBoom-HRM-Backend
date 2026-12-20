const express = require('express');
const { authenticate } = require('../../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../../common/middleware/permission.middleware');
const validate = require('../../../../common/middleware/validation.middleware');
const upload = require('../../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../../common/constants/roles');
const controller = require('../controllers/banners.controller');
const validators = require('../validators/banners.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER, 'MARKETING_MANAGER'));

router.get('/stats', requirePermissions('marketing.view'), controller.stats);
router.post('/upload', requirePermissions('marketing.manage'), upload.single('file'), controller.upload);
router.patch('/reorder', requirePermissions('marketing.manage'), validate(validators.reorderSchema), controller.reorder);
router.get('/', requirePermissions('marketing.view'), controller.list);
router.post('/', requirePermissions('marketing.manage'), validate(validators.createBannerSchema), controller.create);
router.get('/:id', requirePermissions('marketing.view'), controller.detail);
router.put('/:id', requirePermissions('marketing.manage'), validate(validators.updateBannerSchema), controller.update);
router.patch('/:id/status', requirePermissions('marketing.manage'), validate(validators.statusSchema), controller.updateStatus);
router.post('/:id/duplicate', requirePermissions('marketing.manage'), controller.duplicate);
router.delete('/:id', requirePermissions('marketing.manage'), controller.remove);

module.exports = router;
