const express = require('express');
const apiRoutes = require('./routes');
const { errorHandler } = require('./common/middleware/error.middleware');
const { auditContextMiddleware } = require('./common/audit/auditContext');

const createEcomRouter = () => {
  const router = express.Router();
  router.use(auditContextMiddleware);
  router.use(apiRoutes);
  router.use(errorHandler);
  return router;
};

module.exports = { createEcomRouter };
