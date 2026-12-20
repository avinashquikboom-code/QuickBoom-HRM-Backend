const { prisma } = require('../../../common/config/database');

const EXCLUDED_REVENUE_STATUSES = ['CANCELLED', 'REFUNDED'];

const computeCustomerMetrics = (customer) => {
  const orders = customer.orders || [];
  const qualifyingOrders = orders.filter((o) => !EXCLUDED_REVENUE_STATUSES.includes(o.status));
  const totalOrders = orders.length;
  const totalSpent = qualifyingOrders.reduce((sum, o) => sum + Number(o.grandTotal || 0), 0);
  const lastOrderDate =
    orders.length > 0
      ? orders.reduce((latest, o) => (new Date(o.createdAt) > new Date(latest) ? o.createdAt : latest), orders[0].createdAt)
      : null;

  const { orders: _orders, user, ...rest } = customer;
  return {
    ...rest,
    lastLoginAt: user?.lastLoginAt || null,
    totalOrders,
    qualifyingOrdersCount: qualifyingOrders.length,
    totalSpent: Number(totalSpent.toFixed(2)),
    averageOrderValue: qualifyingOrders.length > 0 ? Number((totalSpent / qualifyingOrders.length).toFixed(2)) : 0,
    lastOrderDate,
  };
};

const listCustomers = async (filters = {}) => {
  const {
    search,
    status,
    customerType,
    registrationStartDate,
    registrationEndDate,
    lastOrderStartDate,
    lastOrderEndDate,
    minLoyalty,
    maxLoyalty,
    minSpent,
    maxSpent,
    sortBy = 'newest',
    sortOrder = 'desc',
    skip = 0,
    limit = 20,
  } = filters;

  const where = { deletedAt: null };

  if (status === 'ACTIVE') where.isActive = true;
  if (status === 'INACTIVE') where.isActive = false;

  if (registrationStartDate || registrationEndDate) {
    where.createdAt = {};
    if (registrationStartDate) where.createdAt.gte = new Date(registrationStartDate);
    if (registrationEndDate) where.createdAt.lte = new Date(registrationEndDate);
  }

  if (minLoyalty !== undefined || maxLoyalty !== undefined) {
    where.loyaltyPoints = {};
    if (minLoyalty !== undefined && minLoyalty !== '') where.loyaltyPoints.gte = Number(minLoyalty);
    if (maxLoyalty !== undefined && maxLoyalty !== '') where.loyaltyPoints.lte = Number(maxLoyalty);
  }

  if (search && String(search).trim()) {
    const q = String(search).trim();
    where.OR = [
      { fullName: { contains: q, mode: 'insensitive' } },
      { phone: { contains: q, mode: 'insensitive' } },
      { email: { contains: q, mode: 'insensitive' } },
      { customerCode: { contains: q, mode: 'insensitive' } },
      { id: { contains: q, mode: 'insensitive' } },
    ];
  }

  const rows = await prisma.customer.findMany({
    where,
    include: {
      user: { select: { lastLoginAt: true } },
      orders: {
        select: { id: true, status: true, grandTotal: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const now30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  let enriched = rows.map(computeCustomerMetrics);

  if (customerType === 'NEW') {
    enriched = enriched.filter((c) => new Date(c.createdAt) >= now30d);
  } else if (customerType === 'REPEAT') {
    enriched = enriched.filter((c) => c.qualifyingOrdersCount > 1);
  } else if (customerType === 'INACTIVE') {
    enriched = enriched.filter((c) => !c.isActive);
  } else if (customerType === 'WITH_ORDERS') {
    enriched = enriched.filter((c) => c.totalOrders > 0);
  } else if (customerType === 'WITHOUT_ORDERS') {
    enriched = enriched.filter((c) => c.totalOrders === 0);
  }

  if (lastOrderStartDate) {
    const start = new Date(lastOrderStartDate);
    enriched = enriched.filter((c) => c.lastOrderDate && new Date(c.lastOrderDate) >= start);
  }
  if (lastOrderEndDate) {
    const end = new Date(lastOrderEndDate);
    enriched = enriched.filter((c) => c.lastOrderDate && new Date(c.lastOrderDate) <= end);
  }
  if (minSpent !== undefined && minSpent !== '') {
    enriched = enriched.filter((c) => c.totalSpent >= Number(minSpent));
  }
  if (maxSpent !== undefined && maxSpent !== '') {
    enriched = enriched.filter((c) => c.totalSpent <= Number(maxSpent));
  }

  const dir = sortOrder === 'asc' ? 1 : -1;
  enriched.sort((a, b) => {
    switch (sortBy) {
      case 'oldest':
        return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
      case 'highest_spending':
        return (a.totalSpent - b.totalSpent) * dir;
      case 'most_orders':
        return (a.totalOrders - b.totalOrders) * dir;
      case 'most_loyalty':
        return (a.loyaltyPoints - b.loyaltyPoints) * dir;
      case 'recently_active': {
        const aTime = new Date(a.lastOrderDate || a.lastLoginAt || a.updatedAt).getTime();
        const bTime = new Date(b.lastOrderDate || b.lastLoginAt || b.updatedAt).getTime();
        return (aTime - bTime) * dir;
      }
      case 'newest':
      default:
        return (new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()) * dir;
    }
  });

  const total = enriched.length;
  const items = enriched.slice(skip, skip + limit);
  return { items, total };
};

const getCustomerStats = async () => {
  const now30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const customers = await prisma.customer.findMany({
    where: { deletedAt: null },
    select: {
      id: true,
      isActive: true,
      createdAt: true,
      orders: { select: { status: true, grandTotal: true } },
    },
  });

  let activeCustomers = 0;
  let inactiveCustomers = 0;
  let newCustomers = 0;
  let repeatCustomers = 0;
  let totalOrders = 0;
  let totalCustomerRevenue = 0;

  for (const c of customers) {
    if (c.isActive) activeCustomers += 1;
    else inactiveCustomers += 1;

    if (new Date(c.createdAt) >= now30d) newCustomers += 1;

    totalOrders += c.orders.length;
    const qualifying = c.orders.filter((o) => !EXCLUDED_REVENUE_STATUSES.includes(o.status));
    if (qualifying.length > 1) repeatCustomers += 1;
    for (const o of qualifying) {
      totalCustomerRevenue += Number(o.grandTotal || 0);
    }
  }

  return {
    totalCustomers: customers.length,
    activeCustomers,
    inactiveCustomers,
    newCustomers,
    repeatCustomers,
    totalOrders,
    totalCustomerRevenue: Number(totalCustomerRevenue.toFixed(2)),
  };
};

const findCustomerById = async (id) => {
  const customer = await prisma.customer.findFirst({
    where: { id, deletedAt: null },
    include: {
      user: { select: { lastLoginAt: true } },
      orders: { select: { id: true, status: true, grandTotal: true, createdAt: true } },
    },
  });
  return customer ? computeCustomerMetrics(customer) : null;
};

const listAddresses = (customerId) =>
  prisma.customerAddress.findMany({
    where: { customerId },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
  });

const addAddress = (customerId, data) =>
  prisma.$transaction(async (tx) => {
    if (data.isDefault) {
      await tx.customerAddress.updateMany({ where: { customerId }, data: { isDefault: false } });
    }
    return tx.customerAddress.create({ data: { ...data, customerId } });
  });

const updateAddress = (addressId, customerId, data) =>
  prisma.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({ where: { id: addressId, customerId } });
    if (!existing) return null;
    if (data.isDefault) {
      await tx.customerAddress.updateMany({ where: { customerId }, data: { isDefault: false } });
    }
    return tx.customerAddress.update({
      where: { id: addressId },
      data,
    });
  });

const setDefaultAddress = (addressId, customerId) =>
  prisma.$transaction(async (tx) => {
    const existing = await tx.customerAddress.findFirst({ where: { id: addressId, customerId } });
    if (!existing) return null;
    await tx.customerAddress.updateMany({ where: { customerId }, data: { isDefault: false } });
    return tx.customerAddress.update({
      where: { id: addressId },
      data: { isDefault: true },
    });
  });

const deleteAddress = (addressId, customerId) =>
  prisma.customerAddress.deleteMany({ where: { id: addressId, customerId } });

module.exports = {
  listCustomers,
  getCustomerStats,
  findCustomerById,
  listAddresses,
  addAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
};
