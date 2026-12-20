const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const generateCode = (prefix) => `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
const { ADJUSTMENT_TYPES, ADJUSTMENT_TO_MOVEMENT } = require('../constants/inventory.constants');
const inventoryRepo = require('../repositories/inventory.repository');

const ADJUSTMENT_MOVEMENT_TYPES = [
  'ADJUSTMENT',
  'STOCK_IN',
  'STOCK_OUT',
  'DAMAGE',
  'STOCK_CORRECTION',
];

const listAdjustments = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    type: { in: ADJUSTMENT_MOVEMENT_TYPES },
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
    ...(query.variantId ? { variantId: query.variantId } : {}),
  };

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { referenceId: { contains: q, mode: 'insensitive' } },
      { adjustmentReason: { contains: q, mode: 'insensitive' } },
      { note: { contains: q, mode: 'insensitive' } },
      { variant: { sku: { contains: q, mode: 'insensitive' } } },
      { variant: { product: { name: { contains: q, mode: 'insensitive' } } } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.stockMovement.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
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

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getAdjustmentById = async (id) => {
  const movement = await prisma.stockMovement.findUnique({
    where: { id },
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
  });
  if (!movement) throw new AppError('Stock adjustment not found', 404);
  return movement;
};

const createAdjustment = async (payload, userId) => {
  const {
    warehouseId,
    variantId,
    adjustmentType,
    quantity,
    newQuantity,
    reason,
    referenceNumber,
    notes,
    note,
    allowNegative = false,
  } = payload;

  const [warehouse, variant] = await Promise.all([
    prisma.warehouse.findUnique({ where: { id: warehouseId }, select: { id: true, name: true, isActive: true } }),
    prisma.productVariant.findUnique({
      where: { id: variantId },
      select: { id: true, sku: true, title: true, product: { select: { name: true } } },
    }),
  ]);
  if (!warehouse) throw new AppError('Warehouse not found', 404);
  if (!variant) throw new AppError('Product variant not found', 404);

  const result = await prisma.$transaction(async (tx) => {
    const existing = await inventoryRepo.lockInventoryRow(tx, warehouseId, variantId);
    const currentQty = existing ? existing.quantityOnHand : 0;

    let delta = 0;
    let movementType = 'ADJUSTMENT';

    if (adjustmentType) {
      movementType = ADJUSTMENT_TO_MOVEMENT[adjustmentType] || 'ADJUSTMENT';
      if (adjustmentType === ADJUSTMENT_TYPES.PHYSICAL_CORRECTION) {
        delta = Number(quantity) - currentQty;
      } else if (
        adjustmentType === ADJUSTMENT_TYPES.STOCK_INCREASE ||
        adjustmentType === ADJUSTMENT_TYPES.FOUND_STOCK
      ) {
        if (Number(quantity) <= 0) throw new AppError('Adjustment quantity must be greater than 0', 400);
        delta = Number(quantity);
      } else {
        if (Number(quantity) <= 0) throw new AppError('Adjustment quantity must be greater than 0', 400);
        delta = -Number(quantity);
      }
    } else if (newQuantity !== undefined) {
      delta = Number(newQuantity) - currentQty;
      movementType = 'ADJUSTMENT';
    } else {
      throw new AppError('Either adjustmentType/quantity or newQuantity is required', 400);
    }

    const res = await inventoryRepo.adjustStockTx(tx, {
      warehouseId,
      variantId,
      delta,
      type: movementType,
      userId,
      referenceType: 'ADJUSTMENT',
      referenceId: referenceNumber || generateCode('ADJ'),
      adjustmentReason: reason || null,
      note: notes || note || `${adjustmentType || 'ADJUSTMENT'} (${currentQty} → ${currentQty + delta})`,
      allowNegative,
    });

    return { ...res, currentQty };
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Adjusted stock for ${variant.sku} at ${warehouse.name}: ${result.currentQty} -> ${result.inventory.quantityOnHand}`,
    targetEntity: 'Inventory',
    targetId: result.inventory.id,
    newValues: {
      adjustmentType: adjustmentType || 'PHYSICAL_CORRECTION',
      previousQuantity: result.currentQty,
      quantityDelta: result.movement.quantityDelta,
      newQuantity: result.inventory.quantityOnHand,
      reason: reason || null,
      referenceNumber: result.movement.referenceId,
    },
  });

  return result;
};

const updateThreshold = async (inventoryId, payload, userId) => {
  const existing = await prisma.inventory.findUnique({
    where: { id: inventoryId },
    include: { variant: { select: { sku: true } }, warehouse: { select: { name: true } } },
  });
  if (!existing) throw new AppError('Inventory record not found', 404);

  const updated = await prisma.inventory.update({
    where: { id: inventoryId },
    data: {
      lowStockThreshold: payload.lowStockThreshold,
      ...(payload.reorderQuantity !== undefined ? { reorderQuantity: payload.reorderQuantity } : {}),
    },
    include: inventoryRepo.INVENTORY_INCLUDE,
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Updated low-stock threshold for ${existing.variant.sku} at ${existing.warehouse.name} to ${payload.lowStockThreshold}`,
    targetEntity: 'Inventory',
    targetId: inventoryId,
    previousValues: {
      lowStockThreshold: existing.lowStockThreshold,
      reorderQuantity: existing.reorderQuantity,
    },
    newValues: {
      lowStockThreshold: updated.lowStockThreshold,
      reorderQuantity: updated.reorderQuantity,
    },
  });

  return inventoryRepo.enrichInventoryRow(updated);
};

const listReceipts = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.stockReceipt.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            variant: {
              select: { id: true, sku: true, title: true, product: { select: { id: true, name: true } } },
            },
          },
        },
      },
    }),
    prisma.stockReceipt.count({ where }),
  ]);
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const receiveStock = async (payload, userId) => {
  const warehouse = await prisma.warehouse.findUnique({
    where: { id: payload.warehouseId },
    select: { id: true, name: true },
  });
  if (!warehouse) throw new AppError('Warehouse not found', 404);

  const normalizedItems = payload.items.map((item) => {
    const received = Number(item.receivedQuantity);
    const damaged = Number(item.damagedQuantity || 0);
    const accepted =
      item.acceptedQuantity !== undefined ? Number(item.acceptedQuantity) : Math.max(received - damaged, 0);
    if (damaged + accepted > received) {
      throw new AppError('Damaged + accepted quantity cannot exceed received quantity', 400);
    }
    return {
      variantId: item.variantId,
      receivedQuantity: received,
      damagedQuantity: damaged,
      acceptedQuantity: accepted,
      notes: item.notes || null,
    };
  });

  const receipt = await prisma.$transaction(async (tx) => {
    const created = await tx.stockReceipt.create({
      data: {
        receiptNumber: generateCode('RCPT'),
        warehouseId: payload.warehouseId,
        purchaseReference: payload.purchaseReference || null,
        supplierReference: payload.supplierReference || null,
        notes: payload.notes || null,
        receivedById: userId || null,
        items: {
          create: normalizedItems,
        },
      },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        items: {
          include: {
            variant: {
              select: { id: true, sku: true, title: true, product: { select: { id: true, name: true } } },
            },
          },
        },
      },
    });

    for (const item of normalizedItems) {
      if (item.acceptedQuantity > 0) {
        await inventoryRepo.adjustStockTx(tx, {
          warehouseId: payload.warehouseId,
          variantId: item.variantId,
          delta: item.acceptedQuantity,
          type: 'STOCK_IN',
          userId,
          referenceType: 'RECEIPT',
          referenceId: created.receiptNumber,
          note:
            item.damagedQuantity > 0
              ? `Stock received (${item.acceptedQuantity} accepted, ${item.damagedQuantity} damaged)`
              : `Stock received (${item.acceptedQuantity} accepted)`,
        });
      }
    }

    return created;
  });

  await auditLogService.record({
    actorId: userId,
    action: 'CREATE',
    module: 'Inventory',
    description: `Received stock (${receipt.receiptNumber}) at ${warehouse.name}`,
    targetEntity: 'StockReceipt',
    targetId: receipt.id,
    newValues: {
      receiptNumber: receipt.receiptNumber,
      purchaseReference: receipt.purchaseReference,
      supplierReference: receipt.supplierReference,
      itemCount: receipt.items.length,
    },
  });

  return receipt;
};

module.exports = {
  listAdjustments,
  getAdjustmentById,
  createAdjustment,
  updateThreshold,
  listReceipts,
  receiveStock,
};
