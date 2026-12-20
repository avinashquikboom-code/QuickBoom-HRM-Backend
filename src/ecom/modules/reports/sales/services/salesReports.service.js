const { prisma } = require('../../../../common/config/database');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');

const parseDateWindow = (query = {}) => {
  const now = new Date();
  const end = query.endDate ? new Date(query.endDate) : new Date(now);
  const start = query.startDate
    ? new Date(query.startDate)
    : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

  if (query.endDate && String(query.endDate).length <= 10) {
    end.setHours(23, 59, 59, 999);
  }
  if (query.startDate && String(query.startDate).length <= 10) {
    start.setHours(0, 0, 0, 0);
  }

  const durationMs = Math.max(end.getTime() - start.getTime(), 24 * 60 * 60 * 1000);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs);

  return { start, end, prevStart, prevEnd };
};

const buildOrderWhere = (query = {}, start, end) => {
  const where = {
    createdAt: { gte: start, lte: end },
  };
  if (query.channel && query.channel !== 'ALL') where.channel = query.channel;
  if (query.orderStatus && query.orderStatus !== 'ALL') where.status = query.orderStatus;
  if (query.paymentStatus && query.paymentStatus !== 'ALL') where.paymentStatus = query.paymentStatus;
  if (query.warehouseId) where.warehouseId = query.warehouseId;
  if (query.paymentMethod && query.paymentMethod !== 'ALL') {
    where.payments = { some: { method: query.paymentMethod } };
  }
  if (query.productId || query.categoryId || query.brandId) {
    const variantFilter = {};
    const productFilter = {};
    if (query.productId) variantFilter.productId = query.productId;
    if (query.categoryId) productFilter.categoryId = query.categoryId;
    if (query.brandId) productFilter.brandId = query.brandId;
    if (Object.keys(productFilter).length > 0) variantFilter.product = productFilter;
    where.items = { some: { variant: variantFilter } };
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { orderNumber: { contains: q, mode: 'insensitive' } },
      { customer: { fullName: { contains: q, mode: 'insensitive' } } },
      { customer: { phone: { contains: q, mode: 'insensitive' } } },
    ];
  }
  return where;
};

const pctChange = (curr, prev) => {
  if (!prev) return curr > 0 ? 100 : 0;
  return Number((((curr - prev) / prev) * 100).toFixed(1));
};

const computePeriodMetrics = async (query, start, end) => {
  const baseWhere = buildOrderWhere(query, start, end);
  const eligibleWhere = {
    ...baseWhere,
    ...(query.orderStatus && query.orderStatus !== 'ALL' ? {} : { status: { not: 'CANCELLED' } }),
  };

  const [orderAgg, itemsAgg, matchingOrderIds] = await Promise.all([
    prisma.order.aggregate({
      where: eligibleWhere,
      _count: { id: true },
      _sum: {
        subtotal: true,
        discountTotal: true,
        taxTotal: true,
        shippingTotal: true,
        grandTotal: true,
      },
    }),
    prisma.orderItem.aggregate({
      where: { order: eligibleWhere },
      _sum: { quantity: true },
    }),
    prisma.order.findMany({
      where: baseWhere,
      select: { id: true },
    }),
  ]);

  const orderIds = matchingOrderIds.map((o) => o.id);
  const refundAgg = orderIds.length
    ? await prisma.refund.aggregate({
        where: { orderId: { in: orderIds }, status: 'COMPLETED' },
        _sum: { refundAmount: true },
      })
    : { _sum: { refundAmount: 0 } };

  const grossSales = Number(orderAgg._sum.subtotal || 0);
  const totalDiscounts = Number(orderAgg._sum.discountTotal || 0);
  const totalRefunds = Number(refundAgg._sum.refundAmount || 0);
  const taxCollected = Number(orderAgg._sum.taxTotal || 0);
  const shippingRevenue = Number(orderAgg._sum.shippingTotal || 0);
  const netSales = Math.max(Number((grossSales - totalDiscounts - totalRefunds).toFixed(2)), 0);
  const totalOrders = orderAgg._count.id || 0;
  const itemsSold = Number(itemsAgg._sum.quantity || 0);
  const averageOrderValue = totalOrders > 0 ? Number((netSales / totalOrders).toFixed(2)) : 0;

  return {
    grossSales: Number(grossSales.toFixed(2)),
    totalDiscounts: Number(totalDiscounts.toFixed(2)),
    totalRefunds: Number(totalRefunds.toFixed(2)),
    netSales,
    totalOrders,
    averageOrderValue,
    itemsSold,
    taxCollected: Number(taxCollected.toFixed(2)),
    shippingRevenue: Number(shippingRevenue.toFixed(2)),
  };
};

const getOverview = async (query = {}) => {
  const { start, end, prevStart, prevEnd } = parseDateWindow(query);
  const [current, previous] = await Promise.all([
    computePeriodMetrics(query, start, end),
    computePeriodMetrics(query, prevStart, prevEnd),
  ]);

  return {
    period: { startDate: start.toISOString(), endDate: end.toISOString() },
    metrics: current,
    changes: {
      grossSales: pctChange(current.grossSales, previous.grossSales),
      totalDiscounts: pctChange(current.totalDiscounts, previous.totalDiscounts),
      totalRefunds: pctChange(current.totalRefunds, previous.totalRefunds),
      netSales: pctChange(current.netSales, previous.netSales),
      totalOrders: pctChange(current.totalOrders, previous.totalOrders),
      averageOrderValue: pctChange(current.averageOrderValue, previous.averageOrderValue),
      itemsSold: pctChange(current.itemsSold, previous.itemsSold),
      taxCollected: pctChange(current.taxCollected, previous.taxCollected),
    },
    lastUpdatedAt: new Date().toISOString(),
  };
};

const bucketKey = (date, granularity) => {
  const d = new Date(date);
  if (granularity === 'monthly') {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  if (granularity === 'weekly') {
    const day = d.getDay();
    const diff = d.getDate() - day + (day === 0 ? -6 : 1);
    const monday = new Date(d.setDate(diff));
    return monday.toISOString().slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
};

const getTrends = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const granularity = ['daily', 'weekly', 'monthly'].includes(query.granularity) ? query.granularity : 'daily';
  const where = {
    ...buildOrderWhere(query, start, end),
    ...(query.orderStatus && query.orderStatus !== 'ALL' ? {} : { status: { not: 'CANCELLED' } }),
  };

  const orders = await prisma.order.findMany({
    where,
    select: {
      createdAt: true,
      subtotal: true,
      discountTotal: true,
      items: { select: { quantity: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  const map = new Map();
  for (const o of orders) {
    const key = bucketKey(o.createdAt, granularity);
    const curr = map.get(key) || { date: key, revenue: 0, orders: 0, unitsSold: 0 };
    curr.revenue += Number(o.subtotal || 0) - Number(o.discountTotal || 0);
    curr.orders += 1;
    curr.unitsSold += o.items.reduce((s, i) => s + Number(i.quantity || 0), 0);
    map.set(key, curr);
  }

  return Array.from(map.values()).map((b) => ({
    ...b,
    revenue: Number(b.revenue.toFixed(2)),
  }));
};

const getChannels = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const where = {
    ...buildOrderWhere(query, start, end),
    ...(query.orderStatus && query.orderStatus !== 'ALL' ? {} : { status: { not: 'CANCELLED' } }),
  };

  const orders = await prisma.order.findMany({
    where,
    select: {
      channel: true,
      subtotal: true,
      discountTotal: true,
      items: { select: { quantity: true } },
    },
  });

  const channels = ['ECOM_WEB', 'ECOM_APP', 'POS'];
  const map = new Map(
    channels.map((ch) => [ch, { channel: ch, revenue: 0, orders: 0, unitsSold: 0, aov: 0, sharePercent: 0 }])
  );

  let totalRev = 0;
  for (const o of orders) {
    const row = map.get(o.channel) || { channel: o.channel, revenue: 0, orders: 0, unitsSold: 0, aov: 0, sharePercent: 0 };
    const net = Math.max(Number(o.subtotal || 0) - Number(o.discountTotal || 0), 0);
    row.revenue += net;
    row.orders += 1;
    row.unitsSold += o.items.reduce((s, i) => s + Number(i.quantity || 0), 0);
    totalRev += net;
    map.set(o.channel, row);
  }

  return Array.from(map.values()).map((r) => ({
    ...r,
    revenue: Number(r.revenue.toFixed(2)),
    aov: r.orders > 0 ? Number((r.revenue / r.orders).toFixed(2)) : 0,
    sharePercent: totalRev > 0 ? Number(((r.revenue / totalRev) * 100).toFixed(1)) : 0,
  }));
};

const getProductsPerformance = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const { page, limit, skip } = parsePagination(query);
  const orderWhere = {
    ...buildOrderWhere(query, start, end),
    ...(query.orderStatus && query.orderStatus !== 'ALL' ? {} : { status: { not: 'CANCELLED' } }),
  };

  const orderItems = await prisma.orderItem.findMany({
    where: { order: orderWhere },
    select: {
      orderId: true,
      sku: true,
      productName: true,
      quantity: true,
      unitPrice: true,
      discount: true,
      lineTotal: true,
      variant: {
        select: {
          product: {
            select: {
              id: true,
              name: true,
              images: true,
              category: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });

  const prodMap = new Map();
  for (const item of orderItems) {
    const pid = item.variant?.product?.id || item.sku;
    const curr = prodMap.get(pid) || {
      productId: pid,
      productName: item.variant?.product?.name || item.productName,
      sku: item.sku,
      categoryName: item.variant?.product?.category?.name || 'Uncategorized',
      imageUrl: item.variant?.product?.images?.[0] || null,
      unitsSold: 0,
      grossRevenue: 0,
      discounts: 0,
      netRevenue: 0,
      orderIds: new Set(),
      returnQuantity: 0,
    };
    const gross = Number(item.unitPrice || 0) * Number(item.quantity || 0);
    const disc = Number(item.discount || 0);
    curr.unitsSold += Number(item.quantity || 0);
    curr.grossRevenue += gross;
    curr.discounts += disc;
    curr.netRevenue += Math.max(gross - disc, 0);
    curr.orderIds.add(item.orderId);
    prodMap.set(pid, curr);
  }

  let rows = Array.from(prodMap.values()).map((r) => ({
    productId: r.productId,
    productName: r.productName,
    sku: r.sku,
    categoryName: r.categoryName,
    imageUrl: r.imageUrl,
    unitsSold: r.unitsSold,
    grossRevenue: Number(r.grossRevenue.toFixed(2)),
    discounts: Number(r.discounts.toFixed(2)),
    netRevenue: Number(r.netRevenue.toFixed(2)),
    orders: r.orderIds.size,
    returnQuantity: r.returnQuantity,
  }));

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim().toLowerCase();
    rows = rows.filter(
      (r) => r.productName.toLowerCase().includes(q) || r.sku.toLowerCase().includes(q)
    );
  }

  rows.sort((a, b) => b.netRevenue - a.netRevenue);
  const total = rows.length;
  return { items: rows.slice(skip, skip + limit), meta: buildPaginationMeta({ total, page, limit }) };
};

const getCategoriesPerformance = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const orderWhere = {
    ...buildOrderWhere(query, start, end),
    ...(query.orderStatus && query.orderStatus !== 'ALL' ? {} : { status: { not: 'CANCELLED' } }),
  };

  const items = await prisma.orderItem.findMany({
    where: { order: orderWhere },
    select: {
      orderId: true,
      quantity: true,
      lineTotal: true,
      variant: {
        select: {
          product: {
            select: {
              category: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  });

  const catMap = new Map();
  let totalRev = 0;
  for (const item of items) {
    const catName = item.variant?.product?.category?.name || 'Uncategorized';
    const curr = catMap.get(catName) || { categoryName: catName, productsSold: 0, orderIds: new Set(), revenue: 0 };
    const rev = Number(item.lineTotal || 0);
    curr.productsSold += Number(item.quantity || 0);
    curr.orderIds.add(item.orderId);
    curr.revenue += rev;
    totalRev += rev;
    catMap.set(catName, curr);
  }

  return Array.from(catMap.values())
    .map((c) => ({
      categoryName: c.categoryName,
      productsSold: c.productsSold,
      orders: c.orderIds.size,
      revenue: Number(c.revenue.toFixed(2)),
      contributionPercent: totalRev > 0 ? Number(((c.revenue / totalRev) * 100).toFixed(1)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
};

const getPaymentAnalytics = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const orderWhere = buildOrderWhere(query, start, end);

  const payments = await prisma.payment.findMany({
    where: { order: orderWhere },
    select: { method: true, status: true, amount: true, orderId: true },
  });

  const refunds = await prisma.refund.findMany({
    where: { status: 'COMPLETED', createdAt: { gte: start, lte: end } },
    select: { refundMethod: true, refundAmount: true },
  });

  const map = new Map();
  for (const p of payments) {
    const method = p.method || 'OTHER';
    const curr = map.get(method) || {
      method,
      transactionCount: 0,
      successfulPayments: 0,
      failedPayments: 0,
      refundedAmount: 0,
      totalCollected: 0,
    };
    curr.transactionCount += 1;
    if (p.status === 'PAID') {
      curr.successfulPayments += 1;
      curr.totalCollected += Number(p.amount || 0);
    } else if (p.status === 'FAILED') {
      curr.failedPayments += 1;
    } else if (p.status === 'REFUNDED') {
      curr.refundedAmount += Number(p.amount || 0);
    }
    map.set(method, curr);
  }

  for (const r of refunds) {
    const key = r.refundMethod || 'OTHER';
    if (map.has(key)) {
      map.get(key).refundedAmount += Number(r.refundAmount || 0);
    }
  }

  return Array.from(map.values()).map((r) => ({
    ...r,
    totalCollected: Number(r.totalCollected.toFixed(2)),
    refundedAmount: Number(r.refundedAmount.toFixed(2)),
  }));
};

const getOrderStatusBreakdown = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const where = buildOrderWhere({ ...query, orderStatus: 'ALL' }, start, end);

  const grouped = await prisma.order.groupBy({
    by: ['status'],
    where,
    _count: { id: true },
  });

  const total = grouped.reduce((s, g) => s + (g._count.id || 0), 0);
  const statuses = ['PENDING', 'CONFIRMED', 'PROCESSING', 'PACKED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'RETURNED', 'REFUNDED'];
  const map = new Map(grouped.map((g) => [g.status, g._count.id || 0]));

  return statuses.map((status) => {
    const count = map.get(status) || 0;
    return {
      status,
      count,
      percentage: total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0,
    };
  });
};

const getTransactions = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const { page, limit, skip } = parsePagination(query);
  const where = buildOrderWhere(query, start, end);
  const dir = query.sortOrder === 'asc' ? 'asc' : 'desc';
  const orderBy = query.sortBy === 'grandTotal' ? { grandTotal: dir } : { createdAt: dir };

  const [orders, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: {
        customer: { select: { id: true, fullName: true, phone: true } },
        payments: { select: { method: true, status: true }, take: 1 },
      },
    }),
    prisma.order.count({ where }),
  ]);

  const orderIds = orders.map((o) => o.id);
  const refunds = orderIds.length
    ? await prisma.refund.findMany({
        where: { orderId: { in: orderIds }, status: 'COMPLETED' },
        select: { orderId: true, refundAmount: true },
      })
    : [];
  const refundMap = new Map();
  for (const r of refunds) {
    refundMap.set(r.orderId, (refundMap.get(r.orderId) || 0) + Number(r.refundAmount || 0));
  }

  const items = orders.map((o) => {
    const refundAmount = Number((refundMap.get(o.id) || 0).toFixed(2));
    const netAmount = Math.max(Number(o.grandTotal || 0) - refundAmount, 0);
    return {
      id: o.id,
      orderNumber: o.orderNumber,
      createdAt: o.createdAt,
      customerId: o.customer?.id || null,
      customerName: o.customer?.fullName || 'Walk-in Customer',
      channel: o.channel,
      paymentMethod: o.payments?.[0]?.method || '—',
      subtotal: Number(o.subtotal || 0),
      discountTotal: Number(o.discountTotal || 0),
      shippingTotal: Number(o.shippingTotal || 0),
      taxTotal: Number(o.taxTotal || 0),
      refundAmount,
      netAmount: Number(netAmount.toFixed(2)),
      status: o.status,
      paymentStatus: o.paymentStatus,
    };
  });

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const exportSalesCsv = async (query = {}, userId) => {
  const { items } = await getTransactions({ ...query, page: 1, limit: 5000 });
  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'EXPORT',
      module: 'Reports',
      description: `Exported ${items.length} sales report transactions to CSV`,
      targetEntity: 'Order',
    });
  }
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const headers = [
    'Order Number',
    'Order Date',
    'Customer',
    'Channel',
    'Payment Method',
    'Subtotal',
    'Discount',
    'Shipping',
    'Tax',
    'Refund',
    'Net Amount',
    'Order Status',
    'Payment Status',
  ];
  const rows = items.map((r) => [
    r.orderNumber,
    new Date(r.createdAt).toISOString(),
    r.customerName,
    r.channel,
    r.paymentMethod,
    r.subtotal,
    r.discountTotal,
    r.shippingTotal,
    r.taxTotal,
    r.refundAmount,
    r.netAmount,
    r.status,
    r.paymentStatus,
  ]);
  return [headers.map(esc).join(','), ...rows.map((row) => row.map(esc).join(','))].join('\n');
};

module.exports = {
  getOverview,
  getTrends,
  getChannels,
  getProductsPerformance,
  getCategoriesPerformance,
  getPaymentAnalytics,
  getOrderStatusBreakdown,
  getTransactions,
  exportSalesCsv,
};
