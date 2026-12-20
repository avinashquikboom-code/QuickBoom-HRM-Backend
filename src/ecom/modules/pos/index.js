const posRoutes = require('./routes/pos.routes');
const posService = require('./services/pos.service');
const posConstants = require('./constants/pos.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/pos', posRoutes);
};

module.exports = {
  registerRoutes,
  router: posRoutes,
  services: posService,
  constants: posConstants,
};
