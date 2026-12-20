const router = require('./routes/brands.routes');
const service = require('./services/brands.service');
const { invalidateCatalogOnWrite } = require('../../common/cache/catalogCache');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/brands', invalidateCatalogOnWrite, router);
};

module.exports = {
  registerRoutes,
  router,
  services: service,
  constants: {},
};
