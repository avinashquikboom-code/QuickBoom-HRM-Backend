const ecommerceRoutes = require('./routes/ecommerce.routes');
const cartRoutes = require('./routes/cart.routes');
const ordersRoutes = require('./routes/orders.routes');
const adminEcommerceRoutes = require('./routes/admin.ecommerce.routes');
const { reviewsRouter, wishlistRouter, returnsRouter } = require('./routes/customer.extras.routes');
const offersModule = require('../offers');
const bannersRoutes = require('./banners/routes/banners.routes');
const storefrontRoutes = require('./routes/storefront.routes');
const ecommerceService = require('./services/ecommerce.service');
const ecommerceConstants = require('./constants/ecommerce.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/ecommerce', ecommerceRoutes);
  apiRouter.use('/admin/ecommerce', adminEcommerceRoutes);
  apiRouter.use('/cart', cartRoutes);
  apiRouter.use('/orders', ordersRoutes);
  apiRouter.use('/reviews', reviewsRouter);
  apiRouter.use('/wishlist', wishlistRouter);
  apiRouter.use('/returns', returnsRouter);
  apiRouter.use('/coupons', offersModule.router);
  apiRouter.use('/ecommerce/coupons', offersModule.router);
  apiRouter.use('/ecommerce/banners', bannersRoutes);
  apiRouter.use('/storefront', storefrontRoutes);
};

module.exports = {
  registerRoutes,
  router: ecommerceRoutes,
  services: ecommerceService,
  constants: ecommerceConstants,
};
