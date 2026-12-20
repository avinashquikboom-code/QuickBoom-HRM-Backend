const integrationsRouter = require('./routes/integrations.routes');
const integrationsService = require('./services/integrations.service');
const integrationsConstants = require('./constants/integrations.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/ecommerce/integrations', integrationsRouter);
  apiRouter.use('/admin/integrations', integrationsRouter);
};

module.exports = {
  registerRoutes,
  router: integrationsRouter,
  services: integrationsService,
  constants: integrationsConstants,
};
