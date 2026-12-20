const { prisma } = require('../../../common/config/database');

const findCartByCustomer = (customerId) =>
  prisma.cart.findFirst({
    where: { customerId },
    include: {
      items: {
        include: {
          variant: {
            include: { product: { select: { id: true, name: true, slug: true, images: true, taxRate: true } } },
          },
        },
      },
    },
  });

const createCart = (customerId) =>
  prisma.cart.create({ data: { customerId }, include: { items: true } });

const upsertCartItem = (cartId, variantId, quantity) =>
  prisma.cartItem.upsert({
    where: { cartId_variantId: { cartId, variantId } },
    update: { quantity: { increment: quantity } },
    create: { cartId, variantId, quantity },
  });

const updateCartItemQty = (itemId, cartId, quantity) =>
  prisma.cartItem.updateMany({ where: { id: itemId, cartId }, data: { quantity } });

const deleteCartItem = (itemId, cartId) =>
  prisma.cartItem.deleteMany({ where: { id: itemId, cartId } });

const findOrderByIdempotency = (idempotencyKey) =>
  prisma.order.findUnique({
    where: { idempotencyKey },
    include: { items: true, invoice: true, payments: true },
  });

const findDefaultWarehouse = () =>
  prisma.warehouse.findFirst({ where: { isActive: true }, orderBy: { createdAt: 'asc' } });

const listOrders = async ({ where, skip, limit }) => {
  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        items: true,
        invoice: true,
        delivery: { select: { id: true, status: true, agentUserId: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);
  return { items, total };
};

const findOrderById = (id) =>
  prisma.order.findUnique({
    where: { id },
    include: { items: true, invoice: true, payments: true, delivery: true, warehouse: true },
  });

const updateOrderStatus = (id, status) =>
  prisma.order.update({ where: { id }, data: { status } });

module.exports = {
  findCartByCustomer,
  createCart,
  upsertCartItem,
  updateCartItemQty,
  deleteCartItem,
  findOrderByIdempotency,
  findDefaultWarehouse,
  listOrders,
  findOrderById,
  updateOrderStatus,
};
