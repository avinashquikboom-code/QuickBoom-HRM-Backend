const express = require('express');
const { requirePermissions } = require('../../../../common/middleware/permission.middleware');
const controller = require('../controllers/customerInsights.controller');

const router = express.Router();

router.get('/overview', requirePermissions('reports.view'), controller.overview);
router.get('/acquisition', requirePermissions('reports.view'), controller.acquisition);
router.get('/retention', requirePermissions('reports.view'), controller.retention);
router.get('/cohorts', requirePermissions('reports.view'), controller.cohorts);
router.get('/lifetime-value', requirePermissions('reports.view'), controller.lifetimeValue);
router.get('/segments', requirePermissions('reports.view'), controller.segments);
router.get('/segments/:id/customers', requirePermissions('reports.view'), controller.segmentCustomers);
router.get('/top-customers', requirePermissions('reports.view'), controller.topCustomers);
router.get('/behavior', requirePermissions('reports.view'), controller.behavior);
router.get('/geography', requirePermissions('reports.view'), controller.geography);
router.get('/channels', requirePermissions('reports.view'), controller.channels);
router.get('/engagement-audiences', requirePermissions('reports.view'), controller.engagementAudiences);
router.get('/export', requirePermissions('reports.view'), controller.exportReport);

module.exports = router;
