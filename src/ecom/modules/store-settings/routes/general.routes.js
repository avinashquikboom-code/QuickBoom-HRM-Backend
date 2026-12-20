const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const upload = require('../../../common/middleware/upload.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/general.controller');
const validators = require('../validators/general.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

router.get('/', requirePermissions('store_settings.view'), controller.getGeneral);
router.put(
  '/',
  requirePermissions('store_settings.manage'),
  validate(validators.updateGeneralSchema),
  controller.updateGeneral
);
router.post(
  '/logo',
  requirePermissions('store_settings.manage'),
  upload.single('file'),
  controller.uploadLogo
);
router.delete('/logo', requirePermissions('store_settings.manage'), controller.removeLogo);

module.exports = router;
