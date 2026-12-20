const { prisma } = require('../../../common/config/database');

const findByIdempotencyKey = (idempotencyKey) =>
  prisma.payment.findUnique({ where: { idempotencyKey } });

const findOrderById = (orderId) =>
  prisma.order.findUnique({ where: { id: orderId } });

const recordPaidPaymentTx = (order, { idempotencyKey, method, provider, transactionRef, amount }) =>
  prisma.$transaction(async (tx) => {
    const payment = await tx.payment.create({
      data: {
        orderId: order.id,
        idempotencyKey: idempotencyKey || null,
        method,
        provider: provider || 'MANUAL',
        transactionRef: transactionRef || null,
        amount,
        status: 'PAID',
        paidAt: new Date(),
      },
    });

    await tx.order.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PAID',
        status: order.status === 'PENDING' ? 'CONFIRMED' : order.status,
      },
    });

    return payment;
  });

const listByOrder = (orderId) =>
  prisma.payment.findMany({ where: { orderId }, orderBy: { createdAt: 'desc' } });

module.exports = { findByIdempotencyKey, findOrderById, recordPaidPaymentTx, listByOrder };
