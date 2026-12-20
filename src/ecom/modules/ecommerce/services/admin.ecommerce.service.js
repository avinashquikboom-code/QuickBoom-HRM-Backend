const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const productsModule = require('../../products');
const inventoryModule = require('../../inventory');
const notificationsModule = require('../../notifications');

const ALLOWED_TRANSITIONS = {
  PENDING: ['CONFIRMED', 'PROCESSING', 'CANCELLED'],
  CONFIRMED: ['PROCESSING', 'PACKED', 'SHIPPED', 'CANCELLED'],
  PROCESSING: ['PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  PACKED: ['SHIPPED', 'OUT_FOR_DELIVERY', 'CANCELLED'],
  SHIPPED: ['OUT_FOR_DELIVERY', 'DELIVERED', 'RETURNED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'RETURNED'],
  DELIVERED: ['RETURNED'],
  CANCELLED: [],
  RETURNED: ['REFUNDED'],
  REFUNDED: [],
};

const resolveDateWindow = (range = '30d', from, to) => {
  const now = new Date();
  if (range === 'custom' && from && to) {
    return { start: new Date(from), end: new Date(to) };
  }
  const start = new Date(now);
  if (range === 'today') {
    start.setHours(0, 0, 0, 0);
  } else if (range === '7d') {
    start.setDate(now.getDate() - 7);
  } else if (range === 'month') {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  } else if (range === '90d') {
    start.setDate(now.getDate() - 90);
  } else if (range === '1y') {
    start.setFullYear(now.getFullYear() - 1);
  } else {
    start.setDate(now.getDate() - 30);
  }
  return { start, end: now };
};

const getDashboardStats = async ({ range = '30d', from, to }) => {
  const { start, end } = resolveDateWindow(range, from, to);

  const [
    totalProducts,
    activeProducts,
    inventoryRows,
    ordersInRange,
    totalCustomers,
    newCustomers,
    recentOrders,
    recentCustomers,
    topOrderItems,
  ] = await Promise.all([
    prisma.product.count({ where: { deletedAt: null } }),
    prisma.product.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.inventory.findMany({
      include: { variant: { include: { product: { select: { id: true, name: true } } } } },
    }),
    prisma.order.findMany({
      where: { createdAt: { gte: start, lte: end } },
      orderBy: { createdAt: 'asc' },
      select: { id: true, status: true, paymentStatus: true, grandTotal: true, createdAt: true },
    }),
    prisma.customer.count({ where: { deletedAt: null } }),
    prisma.customer.count({ where: { deletedAt: null, createdAt: { gte: start, lte: end } } }),
    prisma.order.findMany({
      take: 8,
      orderBy: { createdAt: 'desc' },
      include: { customer: { select: { id: true, fullName: true, phone: true } }, items: true },
    }),
    prisma.customer.findMany({
      where: { deletedAt: null },
      take: 6,
      orderBy: { createdAt: 'desc' },
      select: { id: true, fullName: true, email: true, phone: true, createdAt: true },
    }),
    prisma.orderItem.groupBy({
      by: ['sku', 'productName'],
      _sum: { quantity: true, lineTotal: true },
      orderBy: { _sum: { quantity: 'desc' } },
      take: 6,
    }),
  ]);

  let lowStockProducts = 0;
  let outOfStockProducts = 0;
  const lowStockAlerts = [];

  for (const row of inventoryRows) {
    if (row.quantityOnHand <= 0) outOfStockProducts += 1;
    if (row.quantityOnHand <= row.lowStockThreshold) {
      lowStockProducts += 1;
      if (lowStockAlerts.length < 8) {
        lowStockAlerts.push({
          variantId: row.variantId,
          sku: row.variant.sku,
          productName: row.variant.product.name,
          quantityOnHand: row.quantityOnHand,
          lowStockThreshold: row.lowStockThreshold,
        });
      }
    }
  }

  let totalSales = 0;
  let revenue = 0;
  let pendingPayments = 0;
  const statusCounts = { PENDING: 0, PROCESSING: 0, DELIVERED: 0, CANCELLED: 0 };
  const dailyMap = new Map();

  for (const ord of ordersInRange) {
    const amount = Number(ord.grandTotal || 0);
    if (ord.status !== 'CANCELLED') {
      totalSales += amount;
      if (ord.paymentStatus === 'PAID') revenue += amount;
      else pendingPayments += amount;
    }
    if (ord.status === 'PENDING') statusCounts.PENDING += 1;
    if (['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY'].includes(ord.status)) {
      statusCounts.PROCESSING += 1;
    }
    if (ord.status === 'DELIVERED') statusCounts.DELIVERED += 1;
    if (ord.status === 'CANCELLED') statusCounts.CANCELLED += 1;

    const dayKey = ord.createdAt.toISOString().slice(0, 10);
    const prev = dailyMap.get(dayKey) || { date: dayKey, sales: 0, orders: 0 };
    if (ord.status !== 'CANCELLED') prev.sales = Number((prev.sales + amount).toFixed(2));
    prev.orders += 1;
    dailyMap.set(dayKey, prev);
  }

  return {
    metrics: {
      totalProducts,
      activeProducts,
      outOfStockProducts,
      lowStockProducts,
      totalOrders: ordersInRange.length,
      pendingOrders: statusCounts.PENDING,
      processingOrders: statusCounts.PROCESSING,
      deliveredOrders: statusCounts.DELIVERED,
      cancelledOrders: statusCounts.CANCELLED,
      totalCustomers,
      newCustomers,
      totalSales: Number(totalSales.toFixed(2)),
      revenue: Number(revenue.toFixed(2)),
      pendingPayments: Number(pendingPayments.toFixed(2)),
    },
    salesSeries: Array.from(dailyMap.values()),
    topProducts: topOrderItems.map((t) => ({
      sku: t.sku,
      name: t.productName,
      unitsSold: t._sum.quantity || 0,
      revenue: Number(t._sum.lineTotal || 0),
    })),
    recentOrders,
    lowStockAlerts,
    recentCustomers,
  };
};

const ALLOWED_SORT_FIELDS = ['createdAt', 'grandTotal', 'orderNumber', 'status', 'paymentStatus'];

const computeOrderFinancials = (order) => {
  const grandTotal = Number(order.grandTotal || 0);
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const paidSum = payments
    .filter((p) => p.status === 'PAID')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const refundedSum = payments
    .filter((p) => p.status === 'REFUNDED')
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const effectivePaid = order.paymentStatus === 'PAID' && paidSum === 0 ? grandTotal : paidSum;
  const outstandingAmount = Math.max(0, Number((grandTotal - effectivePaid).toFixed(2)));
  return {
    ...order,
    amountPaid: Number(effectivePaid.toFixed(2)),
    refundedAmount: Number(refundedSum.toFixed(2)),
    outstandingAmount,
    allowedTransitions: ALLOWED_TRANSITIONS[order.status] || [],
  };
};

const buildOrderWhere = (query = {}) => {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
    ...(query.channel ? { channel: query.channel } : {}),
    ...(query.customerId ? { customerId: query.customerId } : {}),
  };

  if (query.ids) {
    const idList = String(query.ids)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (idList.length) {
      where.id = { in: idList };
    }
  }

  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { orderNumber: { contains: q, mode: 'insensitive' } },
      { customer: { fullName: { contains: q, mode: 'insensitive' } } },
      { customer: { email: { contains: q, mode: 'insensitive' } } },
      { customer: { phone: { contains: q, mode: 'insensitive' } } },
    ];
  }

  return where;
};

const ORDER_INCLUDE = {
  customer: { select: { id: true, fullName: true, phone: true, email: true } },
  warehouse: { select: { id: true, code: true, name: true } },
  items: {
    include: {
      variant: {
        select: {
          id: true,
          size: true,
          color: true,
          images: true,
          product: { select: { id: true, name: true, images: true } },
        },
      },
    },
  },
  payments: true,
  invoice: true,
  delivery: {
    include: {
      agentUser: { select: { id: true, fullName: true, phone: true } },
    },
  },
  returnRequests: true,
};

const listAdminOrders = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = buildOrderWhere(query);
  const sortBy = ALLOWED_SORT_FIELDS.includes(query.sortBy) ? query.sortBy : 'createdAt';
  const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [sortBy]: sortOrder },
      include: ORDER_INCLUDE,
    }),
    prisma.order.count({ where }),
  ]);

  return {
    items: items.map(computeOrderFinancials),
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getAdminOrderStats = async (query = {}) => {
  const where = buildOrderWhere({
    startDate: query.startDate,
    endDate: query.endDate,
    channel: query.channel,
  });

  const orders = await prisma.order.findMany({
    where,
    select: { status: true, paymentStatus: true, grandTotal: true },
  });

  let pendingOrders = 0;
  let processingOrders = 0;
  let deliveredOrders = 0;
  let cancelledOrders = 0;
  let totalRevenue = 0;

  for (const ord of orders) {
    if (ord.status === 'PENDING') pendingOrders += 1;
    if (['CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY'].includes(ord.status)) {
      processingOrders += 1;
    }
    if (ord.status === 'DELIVERED') deliveredOrders += 1;
    if (ord.status === 'CANCELLED') cancelledOrders += 1;
    if (ord.status !== 'CANCELLED' && ord.paymentStatus === 'PAID') {
      totalRevenue += Number(ord.grandTotal || 0);
    }
  }

  return {
    totalOrders: orders.length,
    pendingOrders,
    processingOrders,
    deliveredOrders,
    cancelledOrders,
    totalRevenue: Number(totalRevenue.toFixed(2)),
  };
};

const getAdminOrderById = async (orderId) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  });
  if (!order) throw new AppError('Order not found', 404);
  return computeOrderFinancials(order);
};

const getOrCreateOrderInvoice = async (orderId) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: ORDER_INCLUDE,
  });
  if (!order) throw new AppError('Order not found', 404);

  let invoice = order.invoice;
  if (!invoice) {
    const suffix = Math.random().toString(36).slice(2, 6).toUpperCase();
    invoice = await prisma.invoice.create({
      data: {
        invoiceNumber: `HK-INV-${Date.now().toString().slice(-6)}-${suffix}`,
        orderId: order.id,
        totalAmount: order.grandTotal,
        taxAmount: order.taxTotal,
      },
    });
  }

  return {
    invoice,
    order: computeOrderFinancials({ ...order, invoice }),
  };
};

const updateAdminOrderStatus = async (orderId, { status, note, internalNotes, reason }, adminUserId) => {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: true, customer: true },
  });
  if (!order) throw new AppError('Order not found', 404);

  const allowed = ALLOWED_TRANSITIONS[order.status] || [];
  if (status && status !== order.status && !allowed.includes(status)) {
    throw new AppError(`Invalid order status transition from ${order.status} to ${status}`, 400);
  }

  const transitionNote = (reason || note || '').trim();
  if (status === 'CANCELLED' && order.status !== 'CANCELLED' && !transitionNote) {
    throw new AppError('Cancellation reason is required when cancelling an order', 400);
  }

  const nextHistory = Array.isArray(order.statusHistory) ? [...order.statusHistory] : [];
  if (status && status !== order.status) {
    nextHistory.push({
      from: order.status,
      to: status,
      note: transitionNote || null,
      changedBy: adminUserId,
      changedAt: new Date().toISOString(),
    });
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (status === 'CANCELLED' && order.status !== 'CANCELLED') {
      for (const item of order.items) {
        await inventoryModule.services.adjustStockTx(tx, {
          warehouseId: order.warehouseId,
          variantId: item.variantId,
          delta: item.quantity,
          type: 'RETURN',
          userId: adminUserId,
          referenceType: 'ORDER_CANCEL',
          referenceId: order.id,
          note: `Stock restored by admin cancellation for ${order.orderNumber}`,
        });
      }
    }

    return tx.order.update({
      where: { id: order.id },
      data: {
        ...(status ? { status } : {}),
        ...(internalNotes !== undefined ? { internalNotes } : {}),
        statusHistory: nextHistory,
      },
      include: ORDER_INCLUDE,
    });
  });

  if (status && order.customer?.userId) {
    await notificationsModule.services.dispatch({
      userId: order.customer.userId,
      title: `Order ${order.orderNumber} updated`,
      body: `Your order status is now ${status.replace(/_/g, ' ')}.`,
      type: 'ORDER_UPDATE',
      data: { orderId: order.id, status },
    });
  }

  return computeOrderFinancials(updated);
};

const deleteCategorySafe = async (categoryId) => {
  const productCount = await prisma.product.count({ where: { categoryId, deletedAt: null } });
  if (productCount > 0) {
    throw new AppError(`Cannot delete category with ${productCount} active products`, 400);
  }
  return prisma.category.update({
    where: { id: categoryId },
    data: { deletedAt: new Date(), isActive: false },
  });
};

module.exports = {
  getDashboardStats,
  listAdminOrders,
  getAdminOrderStats,
  getAdminOrderById,
  getOrCreateOrderInvoice,
  updateAdminOrderStatus,
  deleteCategorySafe,
  productsService: productsModule.services,
  inventoryService: inventoryModule.services,
};
