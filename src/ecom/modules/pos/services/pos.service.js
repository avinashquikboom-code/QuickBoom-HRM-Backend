const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/pos.repository');
const ecommerceModule = require('../../ecommerce');

const openSession = async (operatorId, { warehouseId, openingCash }) => {
  const existing = await repo.findOpenSessionByOperator(operatorId);
  if (existing) throw new AppError('Operator already has an open POS session', 409);
  return repo.createSession({ warehouseId, operatorId, openingCash });
};

const closeSession = (id, closingCash) => repo.closeSession(id, closingCash);

const checkout = async (payload, user) => {
  const session = await repo.findOpenSessionById(payload.sessionId);
  if (!session) throw new AppError('Active POS session not found', 404);

  const order = await ecommerceModule.services.createOrder({
    payload: { ...payload, channel: 'POS' },
    user,
  });

  const posSale = await repo.findOrCreatePosSale({
    sessionId: session.id,
    orderId: order.id,
    referenceNo: payload.referenceNo,
  });

  await auditLogService.record({
    actorId: user?.id,
    action: 'POS_SALE_COMPLETED',
    module: 'POS',
    entityType: 'PosSale',
    entityId: posSale.id,
    description: `Completed POS sale for order ${order.orderNumber} (₹${order.grandTotal})`,
    afterData: { orderId: order.id, orderNumber: order.orderNumber, grandTotal: order.grandTotal },
  });

  return { order, posSale };
};

const listSales = () => repo.listSales();

module.exports = { openSession, closeSession, checkout, listSales };
