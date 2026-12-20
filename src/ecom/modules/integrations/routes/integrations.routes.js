const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/integrations.controller');
const validators = require('../validators/integrations.validator');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

router.get('/', requirePermissions('integrations.view'), controller.list);
router.get('/:provider', requirePermissions('integrations.view'), controller.getOne);
router.put(
  '/:provider',
  requirePermissions('integrations.manage'),
  validate(validators.configureIntegrationSchema),
  controller.configure
);
router.post('/:provider/test', requirePermissions('integrations.manage'), controller.test);
router.patch(
  '/:provider/status',
  requirePermissions('integrations.manage'),
  validate(validators.toggleStatusSchema),
  controller.updateStatus
);

module.exports = router;
