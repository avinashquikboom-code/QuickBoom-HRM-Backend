const authRoutes = require('./routes/auth.routes');
const authService = require('./services/auth.service');
const authConstants = require('./constants/auth.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/auth', authRoutes);
};

module.exports = {
  registerRoutes,
  router: authRoutes,
  services: authService,
  constants: authConstants,
};
