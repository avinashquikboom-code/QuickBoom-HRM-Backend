const deliveryRoutes = require('./routes/delivery.routes');
const deliveryService = require('./services/delivery.service');
const deliveryConstants = require('./constants/delivery.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/delivery', deliveryRoutes);
};

module.exports = {
  registerRoutes,
  router: deliveryRoutes,
  services: deliveryService,
  constants: deliveryConstants,
};
