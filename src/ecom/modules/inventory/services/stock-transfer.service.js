const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const generateCode = (prefix) => `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
const { TRANSFER_STATUS } = require('../constants/inventory.constants');
const inventoryRepo = require('../repositories/inventory.repository');

const TRANSFER_INCLUDE = {
  sourceWarehouse: { select: { id: true, code: true, name: true } },
  destinationWarehouse: { select: { id: true, code: true, name: true } },
  items: {
    include: {
      variant: {
        select: {
          id: true,
          sku: true,
          title: true,
          product: { select: { id: true, name: true } },
        },
      },
    },
  },
};

const listTransfers = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {};
  if (query.status) where.status = query.status;
  if (query.warehouseId) {
    where.OR = [
      { sourceWarehouseId: query.warehouseId },
      { destinationWarehouseId: query.warehouseId },
    ];
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.AND = [
      {
        OR: [
          { transferNumber: { contains: q, mode: 'insensitive' } },
          { reference: { contains: q, mode: 'insensitive' } },
          { notes: { contains: q, mode: 'insensitive' } },
        ],
      },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.stockTransfer.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: TRANSFER_INCLUDE,
    }),
    prisma.stockTransfer.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getTransferById = async (id) => {
  const transfer = await prisma.stockTransfer.findUnique({
    where: { id },
    include: TRANSFER_INCLUDE,
  });
  if (!transfer) throw new AppError('Stock transfer not found', 404);
  return transfer;
};

const submitTransferTx = async (tx, transfer, userId) => {
  for (const item of transfer.items) {
    const sourceInv = await inventoryRepo.lockInventoryRow(tx, transfer.sourceWarehouseId, item.variantId);
    const onHand = sourceInv ? sourceInv.quantityOnHand : 0;
    const reserved = sourceInv ? sourceInv.quantityReserved : 0;
    const available = onHand - reserved;
    if (available < item.quantity) {
      throw new AppError(
        `Insufficient available stock at source warehouse for ${item.variant?.sku || item.variantId} (available: ${available})`,
        400
      );
    }

    await inventoryRepo.adjustStockTx(tx, {
      warehouseId: transfer.sourceWarehouseId,
      variantId: item.variantId,
      delta: -item.quantity,
      type: 'TRANSFER_OUT',
      userId,
      referenceType: 'TRANSFER',
      referenceId: transfer.transferNumber,
      note: `Transfer ${transfer.transferNumber} dispatched to ${transfer.destinationWarehouse?.name || 'destination'}`,
    });

    await inventoryRepo.adjustStockTx(tx, {
      warehouseId: transfer.destinationWarehouseId,
      variantId: item.variantId,
      delta: 0,
      incomingDelta: item.quantity,
      type: 'ADJUSTMENT',
      userId,
      referenceType: 'TRANSFER',
      referenceId: transfer.transferNumber,
      note: `Incoming transfer ${transfer.transferNumber} scheduled (+${item.quantity} incoming)`,
    });
  }

  return tx.stockTransfer.update({
    where: { id: transfer.id },
    data: {
      status: TRANSFER_STATUS.IN_TRANSIT,
      submittedById: userId || null,
      submittedAt: new Date(),
    },
    include: TRANSFER_INCLUDE,
  });
};

const createTransfer = async (payload, userId) => {
  if (payload.sourceWarehouseId === payload.destinationWarehouseId) {
    throw new AppError('Source and destination warehouses must be different', 400);
  }

  const [sourceWh, destWh] = await Promise.all([
    prisma.warehouse.findUnique({ where: { id: payload.sourceWarehouseId }, select: { id: true, name: true } }),
    prisma.warehouse.findUnique({ where: { id: payload.destinationWarehouseId }, select: { id: true, name: true } }),
  ]);
  if (!sourceWh) throw new AppError('Source warehouse not found', 404);
  if (!destWh) throw new AppError('Destination warehouse not found', 404);

  const result = await prisma.$transaction(async (tx) => {
    // Validate stock availability before creating
    for (const item of payload.items) {
      const inv = await inventoryRepo.lockInventoryRow(tx, payload.sourceWarehouseId, item.variantId);
      const available = inv ? inv.quantityOnHand - inv.quantityReserved : 0;
      if (available < item.quantity) {
        throw new AppError(`Insufficient available stock for variant ${item.variantId} (available: ${available})`, 400);
      }
    }

    const created = await tx.stockTransfer.create({
      data: {
        transferNumber: generateCode('TRF'),
        sourceWarehouseId: payload.sourceWarehouseId,
        destinationWarehouseId: payload.destinationWarehouseId,
        status: TRANSFER_STATUS.DRAFT,
        reference: payload.reference || null,
        notes: payload.notes || null,
        createdById: userId || null,
        items: {
          create: payload.items.map((item) => ({
            variantId: item.variantId,
            quantity: Number(item.quantity),
          })),
        },
      },
      include: TRANSFER_INCLUDE,
    });

    if (payload.submitImmediately) {
      return submitTransferTx(tx, created, userId);
    }

    return created;
  });

  await auditLogService.record({
    actorId: userId,
    action: 'CREATE',
    module: 'Inventory',
    description: `Created stock transfer ${result.transferNumber} (${sourceWh.name} -> ${destWh.name}) [${result.status}]`,
    targetEntity: 'StockTransfer',
    targetId: result.id,
    newValues: {
      transferNumber: result.transferNumber,
      status: result.status,
      itemCount: result.items.length,
    },
  });

  return result;
};

const submitTransfer = async (id, userId) => {
  const updated = await prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUnique({
      where: { id },
      include: TRANSFER_INCLUDE,
    });
    if (!transfer) throw new AppError('Stock transfer not found', 404);
    if (transfer.status !== TRANSFER_STATUS.DRAFT) {
      throw new AppError(`Only DRAFT transfers can be submitted (current: ${transfer.status})`, 400);
    }
    return submitTransferTx(tx, transfer, userId);
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Submitted stock transfer ${updated.transferNumber} for transit`,
    targetEntity: 'StockTransfer',
    targetId: updated.id,
    newValues: { status: updated.status },
  });

  return updated;
};

const receiveTransfer = async (id, payload = {}, userId) => {
  const updated = await prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUnique({
      where: { id },
      include: TRANSFER_INCLUDE,
    });
    if (!transfer) throw new AppError('Stock transfer not found', 404);
    if (transfer.status === TRANSFER_STATUS.RECEIVED) {
      throw new AppError('Transfer has already been received', 400);
    }
    if (![TRANSFER_STATUS.SUBMITTED, TRANSFER_STATUS.IN_TRANSIT].includes(transfer.status)) {
      throw new AppError(`Transfer in ${transfer.status} status cannot be received`, 400);
    }

    const receivedMap = new Map(
      (payload.items || []).map((i) => [i.variantId, Number(i.receivedQuantity)])
    );

    for (const item of transfer.items) {
      const receiveQty = receivedMap.has(item.variantId) ? receivedMap.get(item.variantId) : item.quantity;
      if (receiveQty > item.quantity) {
        throw new AppError(`Received quantity cannot exceed transferred quantity (${item.quantity})`, 400);
      }

      if (receiveQty > 0) {
        await inventoryRepo.adjustStockTx(tx, {
          warehouseId: transfer.destinationWarehouseId,
          variantId: item.variantId,
          delta: receiveQty,
          incomingDelta: -item.quantity,
          type: 'TRANSFER_IN',
          userId,
          referenceType: 'TRANSFER',
          referenceId: transfer.transferNumber,
          note: payload.notes || `Transfer ${transfer.transferNumber} received at ${transfer.destinationWarehouse?.name || 'destination'}`,
        });
      }

      await tx.stockTransferItem.update({
        where: { id: item.id },
        data: { receivedQuantity: receiveQty },
      });
    }

    return tx.stockTransfer.update({
      where: { id: transfer.id },
      data: {
        status: TRANSFER_STATUS.RECEIVED,
        receivedById: userId || null,
        receivedAt: new Date(),
      },
      include: TRANSFER_INCLUDE,
    });
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Received stock transfer ${updated.transferNumber}`,
    targetEntity: 'StockTransfer',
    targetId: updated.id,
    newValues: { status: updated.status },
  });

  return updated;
};

const cancelTransfer = async (id, userId) => {
  const updated = await prisma.$transaction(async (tx) => {
    const transfer = await tx.stockTransfer.findUnique({
      where: { id },
      include: TRANSFER_INCLUDE,
    });
    if (!transfer) throw new AppError('Stock transfer not found', 404);
    if (transfer.status === TRANSFER_STATUS.RECEIVED) {
      throw new AppError('Cannot cancel a transfer that has already been received', 400);
    }
    if (transfer.status === TRANSFER_STATUS.CANCELLED) {
      throw new AppError('Transfer is already cancelled', 400);
    }

    if ([TRANSFER_STATUS.SUBMITTED, TRANSFER_STATUS.IN_TRANSIT].includes(transfer.status)) {
      for (const item of transfer.items) {
        await inventoryRepo.adjustStockTx(tx, {
          warehouseId: transfer.sourceWarehouseId,
          variantId: item.variantId,
          delta: item.quantity,
          type: 'TRANSFER_IN',
          userId,
          referenceType: 'TRANSFER_CANCEL',
          referenceId: transfer.transferNumber,
          note: `Transfer ${transfer.transferNumber} cancelled — stock returned to source`,
        });

        await inventoryRepo.adjustStockTx(tx, {
          warehouseId: transfer.destinationWarehouseId,
          variantId: item.variantId,
          delta: 0,
          incomingDelta: -item.quantity,
          type: 'ADJUSTMENT',
          userId,
          referenceType: 'TRANSFER_CANCEL',
          referenceId: transfer.transferNumber,
          note: `Transfer ${transfer.transferNumber} cancelled — incoming cleared`,
        });
      }
    }

    return tx.stockTransfer.update({
      where: { id: transfer.id },
      data: {
        status: TRANSFER_STATUS.CANCELLED,
        cancelledAt: new Date(),
      },
      include: TRANSFER_INCLUDE,
    });
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Inventory',
    description: `Cancelled stock transfer ${updated.transferNumber}`,
    targetEntity: 'StockTransfer',
    targetId: updated.id,
    newValues: { status: updated.status },
  });

  return updated;
};

module.exports = {
  listTransfers,
  getTransferById,
  createTransfer,
  submitTransfer,
  receiveTransfer,
  cancelTransfer,
};
