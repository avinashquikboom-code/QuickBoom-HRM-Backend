const settingsRoutes = require('./routes/settings.routes');
const settingsService = require('./services/settings.service');
const settingsConstants = require('./constants/settings.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/settings', settingsRoutes);
};

module.exports = {
  registerRoutes,
  router: settingsRoutes,
  services: settingsService,
  constants: settingsConstants,
};
