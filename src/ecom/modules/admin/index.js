const {
  adminRouter,
  ecommerceRbacRouter,
  usersRouter,
  rolesRouter,
  permissionsRouter,
} = require('./routes/admin.routes');
const adminService = require('./services/admin.service');
const adminConstants = require('./constants/admin.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/admin/ecommerce', ecommerceRbacRouter);
  apiRouter.use('/admin', adminRouter);
  apiRouter.use('/users', usersRouter);
  apiRouter.use('/roles', rolesRouter);
  apiRouter.use('/permissions', permissionsRouter);
};

module.exports = {
  registerRoutes,
  router: adminRouter,
  services: adminService,
  constants: adminConstants,
};
