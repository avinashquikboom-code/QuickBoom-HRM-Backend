const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/auditLogs.controller');

const router = express.Router();

router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));

router.get('/', requirePermissions('audit_logs.view'), controller.list);
router.get('/stats', requirePermissions('audit_logs.view'), controller.stats);
router.get('/filters', requirePermissions('audit_logs.view'), controller.filters);
router.get('/export', requirePermissions('audit_logs.export'), controller.exportCsv);
router.get('/:id', requirePermissions('audit_logs.view'), controller.detail);

module.exports = router;
