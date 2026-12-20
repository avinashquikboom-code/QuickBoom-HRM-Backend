const paymentsRoutes = require('./routes/payments.routes');
const paymentsService = require('./services/payments.service');
const paymentsConstants = require('./constants/payments.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/payments', paymentsRoutes);
};

module.exports = {
  registerRoutes,
  router: paymentsRoutes,
  services: paymentsService,
  constants: paymentsConstants,
};
