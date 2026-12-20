const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/payments.repository');

const confirmPayment = async (payload) => {
  if (payload.idempotencyKey) {
    const existing = await repo.findByIdempotencyKey(payload.idempotencyKey);
    if (existing) return { payment: existing, alreadyProcessed: true };
  }

  const order = await repo.findOrderById(payload.orderId);
  if (!order) throw new AppError('Order not found', 404);

  const payment = await repo.recordPaidPaymentTx(order, payload);
  await auditLogService.record({
    action: 'PAYMENT_CONFIRMED',
    module: 'Payments',
    entityType: 'Payment',
    entityId: payment.id,
    description: `Confirmed ${payment.method} payment of ₹${payment.amount} for order ${order.orderNumber}`,
    afterData: { orderId: order.id, method: payment.method, provider: payment.provider, amount: payment.amount, status: payment.status },
  });
  return { payment, alreadyProcessed: false };
};

const getOrderPayments = (orderId) => repo.listByOrder(orderId);

module.exports = { confirmPayment, getOrderPayments };
