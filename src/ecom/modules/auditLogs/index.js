const auditLogsRouter = require('./routes/auditLogs.routes');
const auditLogsService = require('./services/auditLogs.service');
const auditLogsConstants = require('./constants/auditLogs.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/ecommerce/audit-logs', auditLogsRouter);
  apiRouter.use('/admin/audit-logs', auditLogsRouter);
};

module.exports = {
  registerRoutes,
  router: auditLogsRouter,
  services: auditLogsService,
  constants: auditLogsConstants,
};
