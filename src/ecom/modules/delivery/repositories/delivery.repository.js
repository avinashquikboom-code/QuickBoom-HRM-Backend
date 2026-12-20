const { prisma } = require('../../../common/config/database');

const upsertDelivery = ({ orderId, agentUserId, notes }) =>
  prisma.delivery.upsert({
    where: { orderId },
    update: { agentUserId, notes: notes || null, status: 'ASSIGNED' },
    create: { orderId, agentUserId, notes: notes || null },
  });

const listDeliveries = (where) =>
  prisma.delivery.findMany({
    where,
    orderBy: { assignedAt: 'desc' },
    include: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          grandTotal: true,
          paymentStatus: true,
          shippingAddress: true,
          customer: { select: { fullName: true, phone: true } },
        },
      },
    },
  });

const findDeliveryById = (id) =>
  prisma.delivery.findUnique({
    where: { id },
    include: { order: { include: { customer: true } } },
  });

const updateDeliveryAndOrderTx = (delivery, payload) =>
  prisma.$transaction(async (tx) => {
    const updated = await tx.delivery.update({
      where: { id: delivery.id },
      data: {
        status: payload.status,
        failureReason: payload.failureReason || null,
        proofOfDeliveryUrl: payload.proofOfDeliveryUrl || null,
        recipientName: payload.recipientName || null,
        notes: payload.notes || delivery.notes,
        pickedUpAt: payload.status === 'PICKED_UP' ? new Date() : delivery.pickedUpAt,
        deliveredAt: payload.status === 'DELIVERED' ? new Date() : delivery.deliveredAt,
      },
    });

    if (payload.status === 'OUT_FOR_DELIVERY' || payload.status === 'DELIVERED') {
      await tx.order.update({
        where: { id: delivery.orderId },
        data: { status: payload.status },
      });
    }
    return updated;
  });

const createTrackingLog = (deliveryId, { latitude, longitude }) =>
  prisma.deliveryTrackingLog.create({ data: { deliveryId, latitude, longitude } });

module.exports = {
  upsertDelivery,
  listDeliveries,
  findDeliveryById,
  updateDeliveryAndOrderTx,
  createTrackingLog,
};
