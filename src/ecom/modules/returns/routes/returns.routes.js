const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/returns.controller');
const validators = require('../validators/returns.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER));

router.get('/', requirePermissions('returns.view'), controller.list);
router.get('/stats', requirePermissions('returns.view'), controller.stats);
router.get('/:id', requirePermissions('returns.view'), controller.detail);
router.get('/:id/history', requirePermissions('returns.view'), controller.history);
router.patch('/:id/status', requirePermissions('returns.manage'), validate(validators.updateStatusSchema), controller.updateStatus);
router.post('/:id/approve', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.approve);
router.post('/:id/reject', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.reject);
router.post('/:id/request-information', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.requestInfo);
router.post('/:id/schedule-pickup', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.schedulePickup);
router.post('/:id/receive', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.receive);
router.post('/:id/complete-inspection', requirePermissions('returns.manage'), validate(validators.actionNoteSchema), controller.completeInspection);

module.exports = router;
