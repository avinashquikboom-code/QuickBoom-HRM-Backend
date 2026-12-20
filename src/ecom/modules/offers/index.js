const offersRoutes = require('./routes/offers.routes');
const offersService = require('./services/offers.service');
const offersRepo = require('./repositories/offers.repository');
const offersConstants = require('./constants/offers.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/offers', offersRoutes);
};

module.exports = {
  registerRoutes,
  router: offersRoutes,
  services: {
    ...offersService,
    listActiveOffers: offersRepo.listActiveOffers,
    incrementUsageTx: offersRepo.incrementUsageTx,
  },
  constants: offersConstants,
};
