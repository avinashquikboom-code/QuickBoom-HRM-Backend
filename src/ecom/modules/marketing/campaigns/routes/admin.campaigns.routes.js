const express = require('express');
const { authenticate } = require('../../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../../common/middleware/permission.middleware');
const validate = require('../../../../common/middleware/validation.middleware');
const upload = require('../../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../../common/constants/roles');
const controller = require('../controllers/campaigns.controller');
const validators = require('../validators/campaigns.validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER));

router.get('/stats', requirePermissions('marketing.view'), controller.stats);
router.post('/upload', requirePermissions('marketing.manage'), upload.single('file'), controller.uploadMedia);
router.get('/', requirePermissions('marketing.view'), controller.list);
router.post('/', requirePermissions('marketing.manage'), validate(validators.createCampaignSchema), controller.create);
router.get('/:id', requirePermissions('marketing.view'), controller.detail);
router.put('/:id', requirePermissions('marketing.manage'), validate(validators.updateCampaignSchema), controller.update);
router.delete('/:id', requirePermissions('marketing.manage'), controller.remove);
router.patch('/:id/publish', requirePermissions('marketing.manage'), controller.publish);
router.patch('/:id/pause', requirePermissions('marketing.manage'), controller.pause);
router.patch('/:id/archive', requirePermissions('marketing.manage'), controller.archive);
router.post('/:id/duplicate', requirePermissions('marketing.manage'), controller.duplicate);
router.post('/:id/preview', requirePermissions('marketing.view'), controller.preview);

module.exports = router;
