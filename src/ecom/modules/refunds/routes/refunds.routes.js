const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/refunds.controller');
const validators = require('../validators/refunds.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

router.get('/', requirePermissions('refunds.view'), controller.list);
router.get('/stats', requirePermissions('refunds.view'), controller.stats);
router.get('/:id', requirePermissions('refunds.view'), controller.detail);
router.get('/:id/history', requirePermissions('refunds.view'), controller.history);
router.post('/', requirePermissions('refunds.manage'), validate(validators.createRefundSchema), controller.create);
router.post('/:id/process', requirePermissions('refunds.manage'), validate(validators.processRefundSchema), controller.process);
router.post('/:id/retry', requirePermissions('refunds.manage'), validate(validators.processRefundSchema), controller.retry);

module.exports = router;
