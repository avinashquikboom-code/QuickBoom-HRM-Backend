const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const inventoryService = require('../services/inventory.service');

const getStats = asyncHandler(async (req, res) => {
  const data = await inventoryService.getStats(req.query);
  return apiResponse.success(res, { message: 'Inventory statistics retrieved', data });
});

const listWarehouses = asyncHandler(async (_req, res) => {
  const data = await inventoryService.listWarehouses();
  return apiResponse.success(res, { message: 'Warehouses retrieved', data });
});

const createWarehouse = asyncHandler(async (req, res) => {
  const data = await inventoryService.createWarehouse(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Warehouse created', data });
});

const updateWarehouse = asyncHandler(async (req, res) => {
  const data = await inventoryService.updateWarehouse(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Warehouse updated', data });
});

const updateWarehouseStatus = asyncHandler(async (req, res) => {
  const data = await inventoryService.updateWarehouseStatus(req.params.id, req.body.isActive, req.user?.id);
  return apiResponse.success(res, { message: 'Warehouse status updated', data });
});

const getWarehouseStock = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getWarehouseStock(req.params.warehouseId, req.query);
  return apiResponse.success(res, { message: 'Warehouse stock retrieved', data: items, meta });
});

const getWarehouseStats = asyncHandler(async (req, res) => {
  const data = await inventoryService.getWarehouseStats(req.params.warehouseId);
  return apiResponse.success(res, { message: 'Warehouse statistics retrieved', data });
});

const getInventory = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getInventory(req.query);
  return apiResponse.success(res, { message: 'Inventory retrieved', data: items, meta });
});

const getLowStock = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getInventory({ ...req.query, lowStockOnly: 'true' });
  return apiResponse.success(res, { message: 'Low stock inventory retrieved', data: items, meta });
});

const getOutOfStock = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getInventory({ ...req.query, outOfStockOnly: 'true' });
  return apiResponse.success(res, { message: 'Out of stock inventory retrieved', data: items, meta });
});

const getReservedStock = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getInventory({ ...req.query, stockStatus: 'RESERVED' });
  return apiResponse.success(res, { message: 'Reserved inventory retrieved', data: items, meta });
});

const getInventoryDetail = asyncHandler(async (req, res) => {
  const data = await inventoryService.getInventoryDetail(req.params.id);
  return apiResponse.success(res, { message: 'Inventory detail retrieved', data });
});

const getProductStock = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getProductStock(req.params.productId, req.query);
  return apiResponse.success(res, { message: 'Product stock retrieved', data: items, meta });
});

const getVariantStock = asyncHandler(async (req, res) => {
  const data = await inventoryService.getVariantStock(req.params.variantId);
  return apiResponse.success(res, { message: 'Variant stock retrieved', data });
});

const lookupBarcode = asyncHandler(async (req, res) => {
  const data = await inventoryService.lookupBarcode(req.params.barcode);
  return apiResponse.success(res, { message: 'Barcode stock lookup retrieved', data });
});

const exportInventory = asyncHandler(async (req, res) => {
  const csv = await inventoryService.exportInventoryCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-inventory.csv"');
  return res.status(200).send(csv);
});

const getMovements = asyncHandler(async (req, res) => {
  const { items, meta } = await inventoryService.getMovements(req.query);
  return apiResponse.success(res, { message: 'Stock movements retrieved', data: items, meta });
});

const stockIn = asyncHandler(async (req, res) => {
  const data = await inventoryService.stockIn(req.body, req.user.id);
  return apiResponse.success(res, { message: 'Stock added', data });
});

const stockOut = asyncHandler(async (req, res) => {
  const data = await inventoryService.stockOut(req.body, req.user.id);
  return apiResponse.success(res, { message: 'Stock deducted', data });
});

const adjust = asyncHandler(async (req, res) => {
  const data = await inventoryService.adjustStock(req.body, req.user.id);
  return apiResponse.success(res, { message: 'Stock adjusted', data });
});

const transfer = asyncHandler(async (req, res) => {
  const data = await inventoryService.transferStock(req.body, req.user.id);
  return apiResponse.success(res, { message: 'Stock transferred', data });
});

module.exports = {
  getStats,
  listWarehouses,
  createWarehouse,
  updateWarehouse,
  updateWarehouseStatus,
  getWarehouseStock,
  getWarehouseStats,
  getInventory,
  getLowStock,
  getOutOfStock,
  getReservedStock,
  getInventoryDetail,
  getProductStock,
  getVariantStock,
  lookupBarcode,
  exportInventory,
  getMovements,
  stockIn,
  stockOut,
  adjust,
  transfer,
};
