const AppError = require('../../../common/utils/appError');
const { lockInventoryRow } = require('../repositories/inventory.repository');

const reserveStockTx = async (tx, { warehouseId, variantId, quantity, orderId, userId, note }) => {
  if (quantity <= 0) throw new AppError('Reservation quantity must be greater than 0', 400);
  const existing = await lockInventoryRow(tx, warehouseId, variantId);
  const onHand = existing ? existing.quantityOnHand : 0;
  const reserved = existing ? existing.quantityReserved : 0;
  const available = onHand - reserved;

  if (available < quantity) {
    throw new AppError(`Insufficient available stock for variant ${variantId} (available: ${available})`, 400);
  }

  const nextReserved = reserved + quantity;
  const inventory = await tx.inventory.update({
    where: { warehouseId_variantId: { warehouseId, variantId } },
    data: { quantityReserved: nextReserved },
  });

  const movement = await tx.stockMovement.create({
    data: {
      warehouseId,
      variantId,
      type: 'ORDER_RESERVED',
      quantityDelta: 0,
      previousQuantity: onHand,
      balanceAfter: onHand,
      referenceType: 'ORDER',
      referenceId: orderId || null,
      note: note || `Reserved ${quantity} units for order`,
      createdById: userId || null,
    },
  });

  return { inventory, movement };
};

const releaseStockTx = async (tx, { warehouseId, variantId, quantity, orderId, userId, note }) => {
  if (quantity <= 0) throw new AppError('Release quantity must be greater than 0', 400);

  // Idempotent guard: avoid releasing the same order/variant reservation twice
  if (orderId) {
    const alreadyReleased = await tx.stockMovement.findFirst({
      where: {
        warehouseId,
        variantId,
        referenceType: 'ORDER',
        referenceId: orderId,
        type: 'ORDER_RELEASED',
      },
    });
    if (alreadyReleased) {
      return { skipped: true, movement: alreadyReleased };
    }
  }

  const existing = await lockInventoryRow(tx, warehouseId, variantId);
  const onHand = existing ? existing.quantityOnHand : 0;
  const reserved = existing ? existing.quantityReserved : 0;
  const releaseQty = Math.min(reserved, quantity);

  const inventory = await tx.inventory.upsert({
    where: { warehouseId_variantId: { warehouseId, variantId } },
    update: { quantityReserved: Math.max(reserved - releaseQty, 0) },
    create: { warehouseId, variantId, quantityOnHand: 0, quantityReserved: 0 },
  });

  const movement = await tx.stockMovement.create({
    data: {
      warehouseId,
      variantId,
      type: 'ORDER_RELEASED',
      quantityDelta: 0,
      previousQuantity: onHand,
      balanceAfter: onHand,
      referenceType: 'ORDER',
      referenceId: orderId || null,
      note: note || `Released ${releaseQty} reserved units`,
      createdById: userId || null,
    },
  });

  return { inventory, movement };
};

const fulfillStockTx = async (tx, { warehouseId, variantId, quantity, orderId, userId, note }) => {
  if (quantity <= 0) throw new AppError('Fulfillment quantity must be greater than 0', 400);

  // Idempotent guard: prevent double deduction for the same order & variant
  if (orderId) {
    const alreadyFulfilled = await tx.stockMovement.findFirst({
      where: {
        warehouseId,
        variantId,
        referenceType: 'ORDER',
        referenceId: orderId,
        type: 'ORDER_FULFILLED',
      },
    });
    if (alreadyFulfilled) {
      return { skipped: true, movement: alreadyFulfilled };
    }
  }

  const existing = await lockInventoryRow(tx, warehouseId, variantId);
  const onHand = existing ? existing.quantityOnHand : 0;
  const reserved = existing ? existing.quantityReserved : 0;
  if (onHand < quantity) {
    throw new AppError(`Insufficient physical stock for fulfillment (on hand: ${onHand})`, 400);
  }

  const nextOnHand = onHand - quantity;
  const nextReserved = Math.max(reserved - quantity, 0);

  const inventory = await tx.inventory.update({
    where: { warehouseId_variantId: { warehouseId, variantId } },
    data: { quantityOnHand: nextOnHand, quantityReserved: nextReserved },
  });

  const movement = await tx.stockMovement.create({
    data: {
      warehouseId,
      variantId,
      type: 'ORDER_FULFILLED',
      quantityDelta: -quantity,
      previousQuantity: onHand,
      balanceAfter: nextOnHand,
      referenceType: 'ORDER',
      referenceId: orderId || null,
      note: note || `Fulfilled ${quantity} units for order`,
      createdById: userId || null,
    },
  });

  return { inventory, movement };
};

module.exports = {
  reserveStockTx,
  releaseStockTx,
  fulfillStockTx,
};
