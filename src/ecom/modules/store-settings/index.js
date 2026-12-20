const express = require('express');
const generalRoutes = require('./routes/general.routes');
const { paymentsRouter, gstRouter } = require('./routes/payments.routes');
const shippingRoutes = require('./routes/shipping.routes');
const generalService = require('./services/general.service');
const paymentsService = require('./services/payments.service');
const gstService = require('./services/gst.service');
const shippingService = require('./services/shipping.service');
const constants = require('./constants/store-settings.constants');

const router = express.Router();
router.use('/general', generalRoutes);
router.use('/payments', paymentsRouter);
router.use('/gst', gstRouter);
router.use('/shipping', shippingRoutes);

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/store-settings', router);
  apiRouter.use('/admin/ecommerce/store-settings', router);
};

module.exports = {
  registerRoutes,
  router,
  services: {
    ...generalService,
    ...paymentsService,
    ...gstService,
    ...shippingService,
  },
  constants,
};
