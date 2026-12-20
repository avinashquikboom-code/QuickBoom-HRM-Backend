const AppError = require('../../../common/utils/appError');
const { prisma } = require('../../../common/config/database');

const validateReturnEligibility = async ({ orderId, requestedQuantity }) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, returnRequests: true },
  });
  if (!order) throw new AppError('Order not found', 404);
  if (!['DELIVERED', 'RETURNED'].includes(order.status)) {
    throw new AppError(`Order status ${order.status} is not eligible for return`, 400);
  }
  const totalQty = order.items.reduce((s, i) => s + i.quantity, 0);
  if (requestedQuantity && requestedQuantity > totalQty) {
    throw new AppError('Requested return quantity exceeds purchased quantity', 400);
  }
  return order;
};

module.exports = { validateReturnEligibility };
