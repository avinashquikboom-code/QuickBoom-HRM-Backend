const dataResetRouter = require('./routes/dataReset.routes');
const dataResetService = require('./services/dataReset.service');
const dataResetConstants = require('./constants/dataReset.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/ecommerce/data-reset', dataResetRouter);
  apiRouter.use('/admin/data-reset', dataResetRouter);
};

module.exports = {
  registerRoutes,
  router: dataResetRouter,
  services: dataResetService,
  constants: dataResetConstants,
};
