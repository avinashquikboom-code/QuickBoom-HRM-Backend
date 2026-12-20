const crmRoutes = require('./routes/crm.routes');
const crmConstants = require('./constants/crm.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/crm', crmRoutes);
};

module.exports = {
  registerRoutes,
  router: crmRoutes,
  services: {},
  constants: crmConstants,
};
