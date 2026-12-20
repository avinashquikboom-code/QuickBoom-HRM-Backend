const customersRoutes = require('./routes/customers.routes');
const adminCustomersRoutes = require('./routes/admin.customers.routes');
const customersService = require('./services/customers.service');
const customersConstants = require('./constants/customers.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/customers', customersRoutes);
  apiRouter.use('/admin/customers', adminCustomersRoutes);
};

module.exports = {
  registerRoutes,
  router: customersRoutes,
  adminRouter: adminCustomersRoutes,
  services: customersService,
  constants: customersConstants,
};
