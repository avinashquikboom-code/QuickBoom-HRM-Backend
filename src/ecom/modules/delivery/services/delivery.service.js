const env = require('../../../common/config/environment');
const AppError = require('../../../common/utils/appError');
const { ROLES } = require('../../../common/constants/roles');
const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/delivery.repository');
const ecommerceModule = require('../../ecommerce');
const notificationsModule = require('../../notifications');

const assignDelivery = async ({ orderId, agentUserId, notes }, user) => {
  const order = await ecommerceModule.services.getOrder(orderId, user);
  const delivery = await repo.upsertDelivery({ orderId: order.id, agentUserId, notes });

  await notificationsModule.services.dispatch({
    userId: agentUserId,
    title: 'New Delivery Assigned',
    body: `Order ${order.orderNumber} has been assigned to you.`,
    type: 'DELIVERY_ASSIGNED',
    data: { orderId: order.id, deliveryId: delivery.id },
  });

  await auditLogService.record({
    actorId: user?.id,
    action: 'DELIVERY_ASSIGNED',
    module: 'Delivery',
    entityType: 'Delivery',
    entityId: delivery.id,
    description: `Assigned delivery for order ${order.orderNumber}`,
    afterData: { orderId: order.id, agentUserId, status: delivery.status },
  });

  return delivery;
};

const listAssigned = (user, query) => {
  const where =
    user.role === ROLES.DELIVERY_AGENT
      ? { agentUserId: user.id }
      : query.agentUserId
        ? { agentUserId: String(query.agentUserId) }
        : {};
  return repo.listDeliveries(where);
};

const updateStatus = async (id, payload, user) => {
  const delivery = await repo.findDeliveryById(id);
  if (!delivery) throw new AppError('Delivery not found', 404);
  if (user.role === ROLES.DELIVERY_AGENT && delivery.agentUserId !== user.id) {
    throw new AppError('Unauthorized to update this delivery', 403);
  }

  const updated = await repo.updateDeliveryAndOrderTx(delivery, payload);

  await auditLogService.record({
    actorId: user?.id,
    action: 'DELIVERY_STATUS_UPDATED',
    module: 'Delivery',
    entityType: 'Delivery',
    entityId: delivery.id,
    description: `Updated delivery status for order ${delivery.order?.orderNumber || delivery.orderId} to ${payload.status}`,
    beforeData: { status: delivery.status },
    afterData: { status: payload.status },
    useDiff: true,
  });

  if (delivery.order?.customer?.userId) {
    await notificationsModule.services.dispatch({
      userId: delivery.order.customer.userId,
      title: `Order ${delivery.order.orderNumber} ${payload.status.replace(/_/g, ' ')}`,
      body: `Your order status is now ${payload.status}.`,
      type: 'DELIVERY_UPDATE',
      data: { orderId: delivery.orderId, status: payload.status },
    });
  }

  return updated;
};

const recordLocation = async (id, coords, user) => {
  if (!env.deliveryTrackingEnabled) {
    return { disabled: true };
  }
  const delivery = await repo.findDeliveryById(id);
  if (!delivery || delivery.agentUserId !== user.id) {
    throw new AppError('Assigned delivery not found', 404);
  }
  return repo.createTrackingLog(delivery.id, coords);
};

module.exports = { assignDelivery, listAssigned, updateStatus, recordLocation };
