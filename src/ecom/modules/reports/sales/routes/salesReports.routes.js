const express = require('express');
const { requirePermissions } = require('../../../../common/middleware/permission.middleware');
const controller = require('../controllers/salesReports.controller');

const router = express.Router();

router.get('/overview', requirePermissions('reports.view'), controller.overview);
router.get('/trends', requirePermissions('reports.view'), controller.trends);
router.get('/channels', requirePermissions('reports.view'), controller.channels);
router.get('/products', requirePermissions('reports.view'), controller.products);
router.get('/categories', requirePermissions('reports.view'), controller.categories);
router.get('/payments', requirePermissions('reports.view'), controller.payments);
router.get('/order-status', requirePermissions('reports.view'), controller.orderStatus);
router.get('/transactions', requirePermissions('reports.view'), controller.transactions);
router.get('/export', requirePermissions('reports.view'), controller.exportReport);

module.exports = router;
