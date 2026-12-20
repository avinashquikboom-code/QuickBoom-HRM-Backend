const inventoryRoutes = require('./routes/inventory.routes');
const adminInventoryRoutes = require('./routes/admin.inventory.routes');
const inventoryService = require('./services/inventory.service');
const adjustmentService = require('./services/stock-adjustment.service');
const transferService = require('./services/stock-transfer.service');
const movementService = require('./services/stock-movement.service');
const reservationService = require('./services/stock-reservation.service');
const inventoryRepo = require('./repositories/inventory.repository');
const inventoryConstants = require('./constants/inventory.constants');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/inventory', inventoryRoutes);
  apiRouter.use('/admin/inventory', adminInventoryRoutes);
};

module.exports = {
  registerRoutes,
  router: inventoryRoutes,
  adminRouter: adminInventoryRoutes,
  services: {
    ...inventoryService,
    ...adjustmentService,
    ...transferService,
    ...movementService,
    ...reservationService,
    adjustStockTx: inventoryRepo.adjustStockTx,
  },
  constants: inventoryConstants,
};
