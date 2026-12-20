const express = require('express');
const { checkDatabaseHealth } = require('../common/config/database');
const apiResponse = require('../common/utils/apiResponse');

const modules = [
  require('../modules/auth'),
  require('../modules/admin'),
  require('../modules/products'),
  require('../modules/categories'),
  require('../modules/brands'),
  require('../modules/inventory'),
  require('../modules/customers'),
  require('../modules/offers'),
  require('../modules/marketing'),
  require('../modules/payments'),
  require('../modules/notifications'),
  require('../modules/ecommerce'),
  require('../modules/returns'),
  require('../modules/refunds'),
  require('../modules/product-reviews'),
  require('../modules/pos'),
  require('../modules/delivery'),
  require('../modules/reports'),
  require('../modules/settings'),
  require('../modules/store-settings'),
  require('../modules/integrations'),
  require('../modules/dataReset'),
  require('../modules/auditLogs'),
  require('../modules/crm'),
];

const router = express.Router();

router.get('/health', async (_req, res) => {
  try {
    const db = await checkDatabaseHealth();
    return apiResponse.success(res, {
      message: 'Hopkid Centralized Backend is healthy',
      data: { status: 'UP', database: db, timestamp: new Date().toISOString() },
    });
  } catch (err) {
    return apiResponse.error(res, {
      statusCode: 503,
      message: 'Database health check failed',
      errors: [{ message: err.message }],
    });
  }
});

for (const mod of modules) {
  mod.registerRoutes(router);
}

module.exports = router;
