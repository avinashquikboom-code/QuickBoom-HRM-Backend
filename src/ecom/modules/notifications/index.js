const notificationsRoutes = require('./routes/notifications.routes');
const notificationsService = require('./services/notifications.service');
const notificationsConstants = require('./constants/notifications.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/notifications', notificationsRoutes);
};

module.exports = {
  registerRoutes,
  router: notificationsRoutes,
  services: notificationsService,
  constants: notificationsConstants,
};
