const router = require('./routes/returns.routes');
const service = require('./services/returns.service');
const constants = require('./constants/returns.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/returns', router);
  apiRouter.use('/admin/ecommerce/returns', router);
};

module.exports = {
  registerRoutes,
  router,
  services: service,
  constants,
};
