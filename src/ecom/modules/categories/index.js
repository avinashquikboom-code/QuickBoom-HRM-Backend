const router = require('./routes/categories.routes');
const service = require('./services/categories.service');
const { invalidateCatalogOnWrite } = require('../../common/cache/catalogCache');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/categories', invalidateCatalogOnWrite, router);
};

module.exports = {
  registerRoutes,
  router,
  services: service,
  constants: {},
};
