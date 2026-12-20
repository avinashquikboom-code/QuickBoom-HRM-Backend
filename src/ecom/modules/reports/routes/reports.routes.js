const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/reports.controller');
const salesReportsRoutes = require('../sales/routes/salesReports.routes');
const customerInsightsRoutes = require('../customer-insights/routes/customerInsights.routes');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER, ROLES.HR_ADMIN));

router.use('/sales', salesReportsRoutes);
router.use('/customer-insights', customerInsightsRoutes);
router.get('/sales-summary', controller.salesSummary);
router.get('/inventory-summary', controller.inventorySummary);

module.exports = router;
