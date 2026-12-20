const router = require('./routes/refunds.routes');
const service = require('./services/refunds.service');
const constants = require('./constants/refunds.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/refunds', router);
  apiRouter.use('/admin/ecommerce/refunds', router);
};

module.exports = {
  registerRoutes,
  router,
  services: service,
  constants,
};
