const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const { decryptSecrets } = require('../../../common/utils/secretCrypto');
const repo = require('../repositories/refunds.repository');
const notificationsModule = require('../../notifications');

const listRefunds = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.orderId ? { orderId: query.orderId } : {}),
    ...(query.returnRequestId ? { returnRequestId: query.returnRequestId } : {}),
  };
  const { items, total } = await repo.listRefunds({ where, skip, limit });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getRefundStats = () => repo.getStats();

const getRefundById = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Refund not found', 404);
  return item;
};

const createRefund = async (payload, actorId) => {
  if (payload.idempotencyKey) {
    const existing = await repo.findByIdempotencyKey(payload.idempotencyKey);
    if (existing) return existing;
  }

  const order = await prisma.order.findUnique({
    where: { id: payload.orderId },
    include: { payments: true, customer: true },
  });
  if (!order) throw new AppError('Order not found', 404);

  const paidTotal = order.payments
    .filter((p) => p.status === 'PAID')
    .reduce((s, p) => s + Number(p.amount || 0), 0);
  const maxEligible = paidTotal > 0 ? paidTotal : Number(order.grandTotal || 0);

  const existingRefunds = await prisma.refund.findMany({
    where: { orderId: order.id, status: { in: ['PENDING', 'PROCESSING', 'COMPLETED'] } },
  });
  const alreadyRefunded = existingRefunds.reduce((s, r) => s + Number(r.refundAmount || 0), 0);

  if (alreadyRefunded + Number(payload.refundAmount) > maxEligible + 0.01) {
    throw new AppError(
      `Refund amount exceeds eligible paid amount (max remaining: ₹${Math.max(0, maxEligible - alreadyRefunded).toFixed(2)})`,
      400
    );
  }

  const history = [
    {
      status: 'PENDING',
      note: payload.note || 'Refund initiated',
      actorId: actorId || null,
      at: new Date().toISOString(),
    },
  ];

  const created = await repo.createRefund({
    idempotencyKey: payload.idempotencyKey || null,
    returnRequestId: payload.returnRequestId || null,
    orderId: order.id,
    paymentId: payload.paymentId || order.payments[0]?.id || null,
    refundAmount: payload.refundAmount,
    refundMethod: payload.refundMethod || 'MANUAL_BANK',
    status: 'PENDING',
    history,
  });

  await auditLogService.record({
    actorId,
    action: 'REFUND_INITIATED',
    module: 'Returns',
    entityType: 'Refund',
    entityId: created.id,
    description: `Initiated ₹${created.refundAmount} refund (${created.refundMethod}) for order ${order.orderNumber}`,
    afterData: created,
  });

  return created;
};

const processRefund = async (id, { manualConfirmed, gatewayRefundId, note } = {}, actorId) => {
  const refund = await repo.findById(id);
  if (!refund) throw new AppError('Refund not found', 404);
  if (refund.status === 'COMPLETED') return refund;

  const order = await prisma.order.findUnique({
    where: { id: refund.orderId },
    include: { payments: true, customer: true },
  });
  if (!order) throw new AppError('Order not found', 404);

  const history = Array.isArray(refund.history) ? [...refund.history] : [];
  let resolvedGatewayId = gatewayRefundId || refund.gatewayRefundId || null;

  if (refund.refundMethod === 'GATEWAY') {
    const payment = order.payments.find((p) => p.status === 'PAID' && p.provider === 'RAZORPAY' && p.transactionRef);
    const gwConfig = await prisma.paymentGatewayConfig.findUnique({ where: { code: 'razorpay' } });
    const secrets = gwConfig?.encryptedSecrets ? decryptSecrets(gwConfig.encryptedSecrets) : {};

    if (!payment || !gwConfig?.publicKey || !secrets.secretKey) {
      const failReason = 'Razorpay credentials or paid gateway transaction reference not available';
      const failed = await repo.updateRefund(id, {
        status: 'FAILED',
        failureReason: failReason,
        history: [...history, { status: 'FAILED', note: failReason, actorId, at: new Date().toISOString() }],
      });
      await auditLogService.record({
        actorId,
        action: 'REFUND_FAILED',
        module: 'Returns',
        entityType: 'Refund',
        entityId: id,
        description: failReason,
        status: 'FAILURE',
      });
      return failed;
    }

    try {
      const auth = Buffer.from(`${gwConfig.publicKey}:${secrets.secretKey}`).toString('base64');
      const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.transactionRef)}/refund`, {
        method: 'POST',
        headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Math.round(Number(refund.refundAmount) * 100) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body?.error?.description || `Razorpay refund returned HTTP ${res.status}`);
      }
      resolvedGatewayId = body.id;
    } catch (err) {
      const failReason = err instanceof Error ? err.message : 'Gateway refund failed';
      const failed = await repo.updateRefund(id, {
        status: 'FAILED',
        failureReason: failReason,
        history: [...history, { status: 'FAILED', note: failReason, actorId, at: new Date().toISOString() }],
      });
      await auditLogService.record({
        actorId,
        action: 'REFUND_FAILED',
        module: 'Returns',
        entityType: 'Refund',
        entityId: id,
        description: failReason,
        status: 'FAILURE',
      });
      return failed;
    }
  } else if (!manualConfirmed) {
    throw new AppError('Manual refund confirmation (manualConfirmed: true) is required', 400);
  }

  const completed = await prisma.$transaction(async (tx) => {
    const updatedRefund = await tx.refund.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        gatewayRefundId: resolvedGatewayId,
        failureReason: null,
        processedBy: actorId || null,
        processedAt: new Date(),
        history: [
          ...history,
          { status: 'COMPLETED', note: note || 'Refund completed', actorId, at: new Date().toISOString() },
        ],
      },
    });

    if (refund.returnRequestId) {
      await tx.returnRequest.update({
        where: { id: refund.returnRequestId },
        data: { status: 'REFUNDED', refundAmount: refund.refundAmount },
      });
    }

    if (Number(refund.refundAmount) >= Number(order.grandTotal || 0)) {
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: 'REFUNDED' },
      });
    }

    return updatedRefund;
  });

  await auditLogService.record({
    actorId,
    action: 'REFUND_COMPLETED',
    module: 'Returns',
    entityType: 'Refund',
    entityId: completed.id,
    description: `Completed ₹${completed.refundAmount} refund for order ${order.orderNumber}`,
    afterData: { status: 'COMPLETED', gatewayRefundId: resolvedGatewayId },
  });

  if (order.customer?.userId) {
    await notificationsModule.services.dispatch({
      userId: order.customer.userId,
      title: `Refund Completed for ${order.orderNumber}`,
      body: `₹${completed.refundAmount} has been refunded via ${completed.refundMethod}.`,
      type: 'REFUND_COMPLETED',
      data: { orderId: order.id, refundId: completed.id },
    });
  }

  return completed;
};

const retryRefund = async (id, body, actorId) => {
  const refund = await repo.findById(id);
  if (!refund) throw new AppError('Refund not found', 404);
  if (refund.status !== 'FAILED') {
    throw new AppError('Only FAILED refunds can be retried', 400);
  }
  await auditLogService.record({
    actorId,
    action: 'REFUND_RETRIED',
    module: 'Returns',
    entityType: 'Refund',
    entityId: id,
    description: `Retrying failed refund ${id}`,
  });
  return processRefund(id, body, actorId);
};

const getRefundHistory = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Refund not found', 404);
  return item.history || [];
};

module.exports = {
  listRefunds,
  getRefundStats,
  getRefundById,
  createRefund,
  processRefund,
  retryRefund,
  getRefundHistory,
};
