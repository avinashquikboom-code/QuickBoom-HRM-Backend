const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');

const INVENTORY_INCLUDE = {
  warehouse: {
    select: { id: true, code: true, name: true, type: true, isActive: true, city: true, state: true },
  },
  variant: {
    include: {
      barcodes: { where: { isActive: true }, select: { id: true, code: true, format: true, isPrimary: true } },
      product: {
        select: {
          id: true,
          name: true,
          slug: true,
          images: true,
          status: true,
          category: { select: { id: true, name: true } },
          brand: { select: { id: true, name: true } },
        },
      },
    },
  },
};

const enrichInventoryRow = (row) => {
  const onHand = Number(row.quantityOnHand || 0);
  const reserved = Number(row.quantityReserved || 0);
  const incoming = Number(row.incomingQuantity || 0);
  const available = Math.max(onHand - reserved, 0);
  const threshold = Number(row.lowStockThreshold ?? 5);
  let stockStatus = 'IN_STOCK';
  if (onHand <= 0 || available <= 0) {
    stockStatus = onHand <= 0 ? 'OUT_OF_STOCK' : 'RESERVED_ONLY';
  } else if (available <= threshold) {
    stockStatus = 'LOW_STOCK';
  }
  return {
    ...row,
    availableQuantity: available,
    incomingQuantity: incoming,
    stockStatus,
    primaryBarcode:
      row.variant?.barcodes?.find((b) => b.isPrimary)?.code || row.variant?.barcodes?.[0]?.code || null,
  };
};

const lockInventoryRow = async (tx, warehouseId, variantId) => {
  await tx.$queryRaw`
    SELECT "id" FROM "Inventory"
    WHERE "warehouseId" = ${warehouseId} AND "variantId" = ${variantId}
    FOR UPDATE
  `;
  return tx.inventory.findUnique({
    where: { warehouseId_variantId: { warehouseId, variantId } },
  });
};

const adjustStockTx = async (
  tx,
  {
    warehouseId,
    variantId,
    delta,
    type,
    userId,
    referenceType,
    referenceId,
    adjustmentReason,
    note,
    allowNegative = false,
    reservedDelta = 0,
    incomingDelta = 0,
  }
) => {
  const existing = await lockInventoryRow(tx, warehouseId, variantId);

  const currentQty = existing ? existing.quantityOnHand : 0;
  const currentReserved = existing ? existing.quantityReserved : 0;
  const currentIncoming = existing ? existing.incomingQuantity : 0;

  const nextQty = currentQty + delta;
  const nextReserved = Math.max(currentReserved + reservedDelta, 0);
  const nextIncoming = Math.max(currentIncoming + incomingDelta, 0);

  if (!allowNegative && nextQty < 0) {
    throw new AppError(`Insufficient stock for variant ${variantId} (on hand: ${currentQty})`, 400);
  }

  const threshold = existing ? existing.lowStockThreshold : 5;
  const availableAfter = Math.max(nextQty - nextReserved, 0);
  let nextAlertedAt = existing?.lowStockAlertedAt || null;
  let shouldAlertLowStock = false;

  if (availableAfter > threshold) {
    nextAlertedAt = null;
  } else if (!existing?.lowStockAlertedAt && delta <= 0) {
    nextAlertedAt = new Date();
    shouldAlertLowStock = true;
  }

  const inventory = await tx.inventory.upsert({
    where: { warehouseId_variantId: { warehouseId, variantId } },
    update: {
      quantityOnHand: nextQty,
      quantityReserved: nextReserved,
      incomingQuantity: nextIncoming,
      lowStockAlertedAt: nextAlertedAt,
    },
    create: {
      warehouseId,
      variantId,
      quantityOnHand: nextQty,
      quantityReserved: nextReserved,
      incomingQuantity: nextIncoming,
      lowStockAlertedAt: nextAlertedAt,
    },
  });

  const movement = await tx.stockMovement.create({
    data: {
      warehouseId,
      variantId,
      type,
      quantityDelta: delta,
      previousQuantity: currentQty,
      balanceAfter: nextQty,
      referenceType: referenceType || 'MANUAL',
      referenceId: referenceId || null,
      adjustmentReason: adjustmentReason || null,
      note: note || null,
      createdById: userId || null,
    },
  });

  return { inventory: enrichInventoryRow(inventory), movement, shouldAlertLowStock };
};

const buildInventoryWhere = ({
  warehouseId,
  categoryId,
  brandId,
  productId,
  variantId,
  search,
  stockStatus,
  lowStockOnly,
  outOfStockOnly,
}) => {
  const where = {};
  if (warehouseId) where.warehouseId = warehouseId;
  if (variantId) where.variantId = variantId;

  const variantFilter = {};
  const productFilter = {};

  if (productId) variantFilter.productId = productId;
  if (categoryId) productFilter.categoryId = categoryId;
  if (brandId) productFilter.brandId = brandId;

  if (Object.keys(productFilter).length > 0) {
    variantFilter.product = productFilter;
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    variantFilter.OR = [
      { sku: { contains: q, mode: 'insensitive' } },
      { title: { contains: q, mode: 'insensitive' } },
      { barcodes: { some: { code: { contains: q, mode: 'insensitive' } } } },
      { product: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  if (Object.keys(variantFilter).length > 0) {
    where.variant = variantFilter;
  }

  if (outOfStockOnly || stockStatus === 'OUT_OF_STOCK') {
    where.quantityOnHand = { lte: 0 };
  } else if (stockStatus === 'RESERVED') {
    where.quantityReserved = { gt: 0 };
  } else if (stockStatus === 'AVAILABLE') {
    where.quantityOnHand = { gt: 0 };
  } else if (lowStockOnly || stockStatus === 'LOW_STOCK') {
    where.quantityOnHand = { gt: 0 };
  }

  return where;
};

const listInventory = async (filters) => {
  const {
    warehouseId,
    categoryId,
    brandId,
    productId,
    variantId,
    search,
    stockStatus,
    lowStockOnly,
    outOfStockOnly,
    sortBy = 'updatedAt',
    sortOrder = 'desc',
    skip = 0,
    limit = 20,
  } = filters;

  const where = buildInventoryWhere({
    warehouseId,
    categoryId,
    brandId,
    productId,
    variantId,
    search,
    stockStatus,
    lowStockOnly,
    outOfStockOnly,
  });

  const orderDir = sortOrder === 'asc' ? 'asc' : 'desc';
  const orderByMap = {
    updatedAt: { updatedAt: orderDir },
    onHand: { quantityOnHand: orderDir },
    reserved: { quantityReserved: orderDir },
    threshold: { lowStockThreshold: orderDir },
    sku: { variant: { sku: orderDir } },
    warehouse: { warehouse: { name: orderDir } },
  };
  const orderBy = orderByMap[sortBy] || { updatedAt: 'desc' };

  const requiresPostFilter = Boolean(lowStockOnly || stockStatus === 'LOW_STOCK' || stockStatus === 'AVAILABLE');

  if (requiresPostFilter) {
    const allRows = await prisma.inventory.findMany({
      where,
      orderBy,
      include: INVENTORY_INCLUDE,
    });
    const enriched = allRows.map(enrichInventoryRow).filter((item) => {
      if (lowStockOnly || stockStatus === 'LOW_STOCK') {
        return item.quantityOnHand > 0 && item.availableQuantity <= item.lowStockThreshold;
      }
      if (stockStatus === 'AVAILABLE') {
        return item.availableQuantity > 0;
      }
      return true;
    });
    const total = enriched.length;
    const paged = enriched.slice(skip, skip + limit);
    return { items: paged, total };
  }

  const [rows, total] = await Promise.all([
    prisma.inventory.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: INVENTORY_INCLUDE,
    }),
    prisma.inventory.count({ where }),
  ]);

  return { items: rows.map(enrichInventoryRow), total };
};

const getInventoryStats = async (warehouseId) => {
  const where = warehouseId ? { warehouseId } : {};
  const [rows, warehouseCount] = await Promise.all([
    prisma.inventory.findMany({
      where,
      select: {
        variantId: true,
        quantityOnHand: true,
        quantityReserved: true,
        incomingQuantity: true,
        lowStockThreshold: true,
        variant: { select: { productId: true } },
      },
    }),
    prisma.warehouse.count({ where: { isActive: true } }),
  ]);

  let totalStockUnits = 0;
  let reservedStock = 0;
  let availableStock = 0;
  let incomingStock = 0;
  let lowStockItems = 0;
  let outOfStockItems = 0;
  const productIds = new Set();

  for (const r of rows) {
    const onHand = Number(r.quantityOnHand || 0);
    const reserved = Number(r.quantityReserved || 0);
    const incoming = Number(r.incomingQuantity || 0);
    const avail = Math.max(onHand - reserved, 0);
    totalStockUnits += onHand;
    reservedStock += reserved;
    availableStock += avail;
    incomingStock += incoming;
    if (r.variant?.productId) productIds.add(r.variant.productId);
    if (onHand <= 0) {
      outOfStockItems += 1;
    } else if (avail <= Number(r.lowStockThreshold ?? 5)) {
      lowStockItems += 1;
    }
  }

  return {
    totalStockUnits,
    totalInventoryProducts: productIds.size,
    totalInventorySkus: rows.length,
    lowStockItems,
    outOfStockItems,
    reservedStock,
    availableStock,
    incomingStock,
    totalWarehouses: warehouseCount,
  };
};

const findInventoryById = async (id) => {
  const row = await prisma.inventory.findUnique({
    where: { id },
    include: INVENTORY_INCLUDE,
  });
  return row ? enrichInventoryRow(row) : null;
};

const listMovements = async ({
  warehouseId,
  variantId,
  productId,
  type,
  reference,
  search,
  startDate,
  endDate,
  sortOrder = 'desc',
  skip = 0,
  limit = 20,
}) => {
  const where = {};
  if (warehouseId) where.warehouseId = warehouseId;
  if (variantId) where.variantId = variantId;
  if (type) where.type = type;
  if (productId) {
    where.variant = { productId };
  }
  if (reference && String(reference).trim()) {
    where.referenceId = { contains: String(reference).trim(), mode: 'insensitive' };
  }
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) where.createdAt.lte = new Date(endDate);
  }
  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { referenceId: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { adjustmentReason: { contains: q, mode: 'insensitive' } },
      { variant: { sku: { contains: q, mode: 'insensitive' } } },
      { variant: { title: { contains: q, mode: 'insensitive' } } },
      { variant: { product: { name: { contains: q, mode: 'insensitive' } } } },
      { warehouse: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: sortOrder === 'asc' ? 'asc' : 'desc' },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        variant: {
          select: {
            id: true,
            sku: true,
            title: true,
            product: { select: { id: true, name: true } },
          },
        },
        createdBy: { select: { id: true, fullName: true, email: true } },
      },
    }),
    prisma.stockMovement.count({ where }),
  ]);

  return { items, total };
};

module.exports = {
  INVENTORY_INCLUDE,
  enrichInventoryRow,
  lockInventoryRow,
  adjustStockTx,
  listInventory,
  getInventoryStats,
  findInventoryById,
  listMovements,
};
