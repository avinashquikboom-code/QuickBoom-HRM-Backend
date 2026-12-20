const router = require('./routes/product-reviews.routes');
const service = require('./services/product-reviews.service');
const constants = require('./constants/product-reviews.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/product-reviews', router);
  apiRouter.use('/admin/ecommerce/product-reviews', router);
};

module.exports = {
  registerRoutes,
  router,
  services: service,
  constants,
};
