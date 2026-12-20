const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const inventoryRepo = require('../repositories/inventory.repository');
const movementService = require('./stock-movement.service');
const adjustmentService = require('./stock-adjustment.service');

const listWarehouses = async () => {
  const warehouses = await prisma.warehouse.findMany({
    orderBy: { name: 'asc' },
    include: {
      inventory: {
        select: {
          quantityOnHand: true,
          quantityReserved: true,
          lowStockThreshold: true,
        },
      },
    },
  });

  return warehouses.map((wh) => {
    const totalInventoryItems = wh.inventory.length;
    const totalOnHandQuantity = wh.inventory.reduce((s, r) => s + Number(r.quantityOnHand || 0), 0);
    const totalReservedQuantity = wh.inventory.reduce((s, r) => s + Number(r.quantityReserved || 0), 0);
    const lowStockCount = wh.inventory.filter(
      (r) => Number(r.quantityOnHand || 0) > 0 && r.quantityOnHand - r.quantityReserved <= r.lowStockThreshold
    ).length;
    const { inventory: _inv, ...rest } = wh;
    return {
      ...rest,
      totalInventoryItems,
      totalOnHandQuantity,
      totalReservedQuantity,
      availableQuantity: Math.max(totalOnHandQuantity - totalReservedQuantity, 0),
      lowStockCount,
    };
  });
};

const createWarehouse = async (data, userId) => {
  const existing = await prisma.warehouse.findUnique({ where: { code: data.code } });
  if (existing) throw new AppError(`Warehouse code "${data.code}" already exists`, 409);
  const created = await prisma.warehouse.create({ data });
  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'CREATE',
      module: 'Inventory',
      description: `Created warehouse ${created.name} (${created.code})`,
      targetEntity: 'Warehouse',
      targetId: created.id,
      newValues: created,
    });
  }
  return created;
};

const updateWarehouse = async (id, data, userId) => {
  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing) throw new AppError('Warehouse not found', 404);
  if (data.code && data.code !== existing.code) {
    const dup = await prisma.warehouse.findUnique({ where: { code: data.code } });
    if (dup) throw new AppError(`Warehouse code "${data.code}" already exists`, 409);
  }
  const updated = await prisma.warehouse.update({ where: { id }, data });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Updated warehouse ${updated.name} (${updated.code})`,
    targetEntity: 'Warehouse',
    targetId: id,
    previousValues: existing,
    newValues: updated,
  });
  return updated;
};

const updateWarehouseStatus = async (id, isActive, userId) => {
  const existing = await prisma.warehouse.findUnique({ where: { id } });
  if (!existing) throw new AppError('Warehouse not found', 404);
  const updated = await prisma.warehouse.update({ where: { id }, data: { isActive } });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `${isActive ? 'Activated' : 'Deactivated'} warehouse ${updated.name}`,
    targetEntity: 'Warehouse',
    targetId: id,
    previousValues: { isActive: existing.isActive },
    newValues: { isActive },
  });
  return updated;
};

const getStats = (query = {}) => inventoryRepo.getInventoryStats(query.warehouseId);

const getInventory = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await inventoryRepo.listInventory({
    warehouseId: query.warehouseId,
    categoryId: query.categoryId,
    brandId: query.brandId,
    productId: query.productId,
    variantId: query.variantId,
    search: query.search,
    stockStatus: query.stockStatus,
    lowStockOnly: query.lowStock === 'true' || query.lowStockOnly === 'true',
    outOfStockOnly: query.outOfStockOnly === 'true',
    sortBy: query.sortBy || 'updatedAt',
    sortOrder: query.sortOrder || 'desc',
    skip,
    limit,
  });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getInventoryDetail = async (id) => {
  const record = await inventoryRepo.findInventoryById(id);
  if (!record) throw new AppError('Inventory record not found', 404);
  const { items: recentMovements } = await inventoryRepo.listMovements({
    warehouseId: record.warehouseId,
    variantId: record.variantId,
    skip: 0,
    limit: 20,
  });
  return { ...record, recentMovements };
};

const getProductStock = async (productId, query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await inventoryRepo.listInventory({
    productId,
    warehouseId: query.warehouseId,
    skip,
    limit,
  });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getVariantStock = async (variantId) => {
  const { items } = await inventoryRepo.listInventory({ variantId, skip: 0, limit: 100 });
  return items;
};

const lookupBarcode = async (barcode) => {
  const code = String(barcode || '').trim();
  if (!code) throw new AppError('Barcode is required', 400);

  const record = await prisma.barcode.findFirst({
    where: { code, isActive: true },
    include: {
      variant: {
        include: {
          product: { select: { id: true, name: true, slug: true, images: true } },
          inventory: {
            include: {
              warehouse: { select: { id: true, code: true, name: true, type: true } },
            },
          },
        },
      },
    },
  });

  if (!record) {
    // Also fallback to SKU exact match if someone scans SKU
    const bySku = await prisma.productVariant.findUnique({
      where: { sku: code },
      include: {
        product: { select: { id: true, name: true, slug: true, images: true } },
        inventory: {
          include: {
            warehouse: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
    });
    if (!bySku) throw new AppError(`No product or variant found for barcode "${code}"`, 404);
    return {
      barcode: code,
      variant: bySku,
      stock: bySku.inventory.map(inventoryRepo.enrichInventoryRow),
    };
  }

  return {
    barcode: record.code,
    format: record.format,
    variant: record.variant,
    stock: record.variant.inventory.map(inventoryRepo.enrichInventoryRow),
  };
};

const getWarehouseStock = (warehouseId, query = {}) =>
  getInventory({ ...query, warehouseId });

const getWarehouseStats = async (warehouseId) => {
  const warehouse = await prisma.warehouse.findUnique({ where: { id: warehouseId } });
  if (!warehouse) throw new AppError('Warehouse not found', 404);
  const stats = await inventoryRepo.getInventoryStats(warehouseId);
  return { warehouse, stats };
};

const escapeCsv = (val) => {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const exportInventoryCsv = async (query = {}) => {
  const { items } = await inventoryRepo.listInventory({
    warehouseId: query.warehouseId,
    categoryId: query.categoryId,
    brandId: query.brandId,
    search: query.search,
    stockStatus: query.stockStatus,
    lowStockOnly: query.lowStock === 'true' || query.lowStockOnly === 'true',
    outOfStockOnly: query.outOfStockOnly === 'true',
    skip: 0,
    limit: 5000,
  });

  const headers = [
    'Inventory ID',
    'Product Name',
    'Variant',
    'SKU',
    'Barcode',
    'Warehouse',
    'On Hand',
    'Reserved',
    'Available',
    'Incoming',
    'Low Stock Threshold',
    'Stock Status',
  ];

  const rows = items.map((r) => [
    r.id,
    r.variant?.product?.name || '',
    r.variant?.title || '',
    r.variant?.sku || '',
    r.primaryBarcode || '',
    r.warehouse?.name || '',
    r.quantityOnHand,
    r.quantityReserved,
    r.availableQuantity,
    r.incomingQuantity || 0,
    r.lowStockThreshold,
    r.stockStatus,
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((row) => row.map(escapeCsv).join(','))].join('\n');
};

const getMovements = (query) => movementService.listMovements(query);

const stockIn = (payload, userId) =>
  prisma.$transaction((tx) =>
    inventoryRepo.adjustStockTx(tx, {
      warehouseId: payload.warehouseId,
      variantId: payload.variantId,
      delta: payload.quantity,
      type: 'STOCK_IN',
      userId,
      referenceType: payload.referenceType,
      referenceId: payload.referenceId,
      note: payload.note,
    })
  );

const stockOut = (payload, userId) =>
  prisma.$transaction((tx) =>
    inventoryRepo.adjustStockTx(tx, {
      warehouseId: payload.warehouseId,
      variantId: payload.variantId,
      delta: -payload.quantity,
      type: 'STOCK_OUT',
      userId,
      referenceType: payload.referenceType,
      referenceId: payload.referenceId,
      note: payload.note,
    })
  );

const adjustStock = (payload, userId) => adjustmentService.createAdjustment(payload, userId);

const transferStock = (payload, userId) => {
  if (payload.fromWarehouseId === payload.toWarehouseId) {
    throw new AppError('Source and destination warehouses must be different', 400);
  }
  return prisma.$transaction(async (tx) => {
    const out = await inventoryRepo.adjustStockTx(tx, {
      warehouseId: payload.fromWarehouseId,
      variantId: payload.variantId,
      delta: -payload.quantity,
      type: 'TRANSFER_OUT',
      userId,
      referenceType: 'TRANSFER',
      note: payload.note,
    });

    const into = await inventoryRepo.adjustStockTx(tx, {
      warehouseId: payload.toWarehouseId,
      variantId: payload.variantId,
      delta: payload.quantity,
      type: 'TRANSFER_IN',
      userId,
      referenceType: 'TRANSFER',
      note: payload.note,
    });

    return { out, in: into };
  });
};

module.exports = {
  listWarehouses,
  createWarehouse,
  updateWarehouse,
  updateWarehouseStatus,
  getStats,
  getInventory,
  getInventoryDetail,
  getProductStock,
  getVariantStock,
  lookupBarcode,
  getWarehouseStock,
  getWarehouseStats,
  exportInventoryCsv,
  getMovements,
  stockIn,
  stockOut,
  adjustStock,
  transferStock,
};
