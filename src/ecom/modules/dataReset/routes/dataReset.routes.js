const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/dataReset.controller');
const validators = require('../validators/dataReset.validator');

const router = express.Router();

router.use(authenticate);

router.get(
  '/overview',
  requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  requirePermissions('data_reset.view'),
  controller.overview
);
router.post(
  '/preview',
  requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  requirePermissions('data_reset.view'),
  validate(validators.previewResetSchema),
  controller.preview
);
router.post(
  '/execute',
  requireRoles(ROLES.SUPER_ADMIN),
  requirePermissions('data_reset.execute'),
  validate(validators.executeResetSchema),
  controller.execute
);
router.get(
  '/history',
  requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  requirePermissions('data_reset.view'),
  controller.history
);
router.get(
  '/history/:id',
  requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN),
  requirePermissions('data_reset.view'),
  controller.details
);

module.exports = router;
