const reportsRoutes = require('./routes/reports.routes');
const reportsService = require('./services/reports.service');
const reportsConstants = require('./constants/reports.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/reports', reportsRoutes);
};

module.exports = {
  registerRoutes,
  router: reportsRoutes,
  services: reportsService,
  constants: reportsConstants,
};
