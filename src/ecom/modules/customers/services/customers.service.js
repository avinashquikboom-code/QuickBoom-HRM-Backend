const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const { normalizeEmail, normalizePhone } = require('../../../common/utils/identity');
const repo = require('../repositories/customers.repository');

const listCustomers = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await repo.listCustomers({
    search: query.search ? String(query.search) : null,
    status: query.status,
    customerType: query.customerType,
    registrationStartDate: query.registrationStartDate,
    registrationEndDate: query.registrationEndDate,
    lastOrderStartDate: query.lastOrderStartDate,
    lastOrderEndDate: query.lastOrderEndDate,
    minLoyalty: query.minLoyalty,
    maxLoyalty: query.maxLoyalty,
    minSpent: query.minSpent,
    maxSpent: query.maxSpent,
    sortBy: query.sortBy || 'newest',
    sortOrder: query.sortOrder || 'desc',
    skip,
    limit,
  });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCustomerStats = () => repo.getCustomerStats();

const getCustomerById = async (id) => {
  const customer = await repo.findCustomerById(id);
  if (!customer) throw new AppError('Customer not found', 404);
  return customer;
};

const updateCustomer = async (id, payload, adminUserId) => {
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new AppError('Customer not found', 404);

  if (payload.phone && payload.phone !== existing.phone) {
    const dup = await prisma.customer.findUnique({ where: { phone: payload.phone } });
    if (dup && dup.id !== id) throw new AppError('Phone number already belongs to another customer', 409);
  }
  if (payload.customerCode && payload.customerCode !== existing.customerCode) {
    const dup = await prisma.customer.findUnique({ where: { customerCode: payload.customerCode } });
    if (dup && dup.id !== id) throw new AppError('Customer code already exists', 409);
  }

  const updated = await prisma.customer.update({
    where: { id },
    data: {
      ...(payload.fullName !== undefined ? { fullName: payload.fullName } : {}),
      ...(payload.email !== undefined ? { email: payload.email || null } : {}),
      ...(payload.phone !== undefined ? { phone: payload.phone } : {}),
      ...(payload.notes !== undefined ? { notes: payload.notes || null } : {}),
      ...(payload.customerCode !== undefined ? { customerCode: payload.customerCode || null } : {}),
    },
  });

  await auditLogService.record({
    actorId: adminUserId,
    action: 'UPDATE',
    module: 'Customers',
    description: `Updated customer profile for ${updated.fullName} (${updated.phone})`,
    targetEntity: 'Customer',
    targetId: id,
    previousValues: { fullName: existing.fullName, email: existing.email, phone: existing.phone },
    newValues: { fullName: updated.fullName, email: updated.email, phone: updated.phone },
  });

  return getCustomerById(id);
};

const updateCustomerStatus = async (id, { isActive, reason }, adminUserId) => {
  const existing = await prisma.customer.findFirst({ where: { id, deletedAt: null } });
  if (!existing) throw new AppError('Customer not found', 404);

  if (!isActive && (!reason || !String(reason).trim())) {
    throw new AppError('Reason is required when deactivating a customer account', 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    const cust = await tx.customer.update({
      where: { id },
      data: {
        isActive,
        statusReason: isActive ? null : String(reason).trim(),
        statusUpdatedAt: new Date(),
        statusUpdatedById: adminUserId,
      },
    });
    if (cust.userId) {
      await tx.user.update({
        where: { id: cust.userId },
        data: { isActive },
      });
    }
    return cust;
  });

  await auditLogService.record({
    actorId: adminUserId,
    action: 'UPDATE',
    module: 'Customers',
    description: `${isActive ? 'Activated' : 'Deactivated'} customer ${updated.fullName}${reason ? `: ${reason}` : ''}`,
    targetEntity: 'Customer',
    targetId: id,
    previousValues: { isActive: existing.isActive },
    newValues: { isActive, reason: reason || null },
  });

  return getCustomerById(id);
};

const getCustomerAddresses = async (id) => {
  await getCustomerById(id);
  return repo.listAddresses(id);
};

const getCustomerOrders = async (id, query = {}) => {
  await getCustomerById(id);
  const { page, limit, skip } = parsePagination(query);
  const where = {
    customerId: id,
    ...(query.status ? { status: query.status } : {}),
  };
  if (query.search && String(query.search).trim()) {
    where.orderNumber = { contains: String(query.search).trim(), mode: 'insensitive' };
  }
  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }

  const [items, total] = await Promise.all([
    prisma.order.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        items: { select: { id: true, quantity: true, productName: true, sku: true, lineTotal: true } },
        payments: { select: { id: true, method: true, status: true, amount: true } },
      },
    }),
    prisma.order.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCustomerPurchaseHistory = async (id) => {
  await getCustomerById(id);
  const orders = await prisma.order.findMany({
    where: { customerId: id },
    select: { status: true, grandTotal: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
  });

  let completedPurchases = 0;
  let cancelledOrders = 0;
  let returnedOrders = 0;
  let refundedOrders = 0;
  let totalQualifyingPurchaseValue = 0;
  let lastPurchaseDate = null;

  for (const o of orders) {
    if (o.status === 'DELIVERED') completedPurchases += 1;
    if (o.status === 'CANCELLED') cancelledOrders += 1;
    if (o.status === 'RETURNED') returnedOrders += 1;
    if (o.status === 'REFUNDED') refundedOrders += 1;
    if (!['CANCELLED', 'REFUNDED'].includes(o.status)) {
      totalQualifyingPurchaseValue += Number(o.grandTotal || 0);
      if (!lastPurchaseDate) lastPurchaseDate = o.createdAt;
    }
  }

  return {
    totalPurchases: orders.length,
    completedPurchases,
    cancelledOrders,
    returnedOrders,
    refundedOrders,
    totalQualifyingPurchaseValue: Number(totalQualifyingPurchaseValue.toFixed(2)),
    lastPurchaseDate,
  };
};

const getCustomerLoyalty = async (id) => {
  const customer = await getCustomerById(id);
  const txns = await prisma.loyaltyTransaction.findMany({
    where: { customerId: id },
    select: { type: true, points: true },
  });

  let totalEarned = 0;
  let totalRedeemed = 0;
  let expiredPoints = 0;

  for (const t of txns) {
    if (t.type === 'EARNED' || t.type === 'REFUNDED' || (t.type === 'ADJUSTED' && t.points > 0)) {
      totalEarned += Math.abs(t.points);
    } else if (t.type === 'REDEEMED' || (t.type === 'ADJUSTED' && t.points < 0)) {
      totalRedeemed += Math.abs(t.points);
    } else if (t.type === 'EXPIRED') {
      expiredPoints += Math.abs(t.points);
    }
  }

  return {
    currentBalance: customer.loyaltyPoints,
    totalEarned,
    totalRedeemed,
    expiredPoints,
  };
};

const getCustomerLoyaltyTransactions = async (id, query = {}) => {
  await getCustomerById(id);
  const { page, limit, skip } = parsePagination(query);
  const where = {
    customerId: id,
    ...(query.type ? { type: query.type } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.loyaltyTransaction.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.loyaltyTransaction.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCustomerActivity = async (id) => {
  const customer = await getCustomerById(id);
  const [orders, loyaltyTxns, auditLogs] = await Promise.all([
    prisma.order.findMany({
      where: { customerId: id },
      select: { id: true, orderNumber: true, status: true, grandTotal: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
    prisma.loyaltyTransaction.findMany({
      where: { customerId: id },
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
    prisma.auditLog.findMany({
      where: { entityType: 'Customer', entityId: id },
      orderBy: { createdAt: 'desc' },
      take: 15,
      select: { id: true, action: true, description: true, actorEmailSnapshot: true, createdAt: true },
    }),
  ]);

  const events = [
    {
      id: `reg-${customer.id}`,
      type: 'REGISTRATION',
      title: 'Customer Account Registered',
      description: `Account created for ${customer.fullName}`,
      timestamp: customer.createdAt,
    },
    ...(customer.lastLoginAt
      ? [
          {
            id: `login-${customer.id}`,
            type: 'LOGIN',
            title: 'Last Account Login',
            description: 'Customer signed in',
            timestamp: customer.lastLoginAt,
          },
        ]
      : []),
    ...orders.map((o) => ({
      id: `order-${o.id}`,
      type: 'ORDER',
      title: `Order ${o.orderNumber} (${o.status})`,
      description: `Order amount ₹${Number(o.grandTotal || 0).toFixed(2)}`,
      timestamp: o.createdAt,
    })),
    ...loyaltyTxns.map((l) => ({
      id: `loyalty-${l.id}`,
      type: 'LOYALTY',
      title: `Loyalty ${l.type} (${l.points > 0 ? `+${l.points}` : l.points} pts)`,
      description: l.description || l.referenceId || 'Loyalty points update',
      timestamp: l.createdAt,
    })),
    ...auditLogs.map((a) => ({
      id: `audit-${a.id}`,
      type: 'ADMIN_ACTION',
      title: `Admin ${a.action}`,
      description: a.description,
      timestamp: a.createdAt,
    })),
  ];

  events.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return events;
};

const escapeCsv = (val) => {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const exportCustomersCsv = async (query = {}, adminUserId) => {
  const { items } = await repo.listCustomers({
    search: query.search ? String(query.search) : null,
    status: query.status,
    customerType: query.customerType,
    registrationStartDate: query.registrationStartDate,
    registrationEndDate: query.registrationEndDate,
    sortBy: query.sortBy || 'newest',
    sortOrder: query.sortOrder || 'desc',
    skip: 0,
    limit: 5000,
  });

  await auditLogService.record({
    actorId: adminUserId,
    action: 'EXPORT',
    module: 'Customers',
    description: `Exported ${items.length} customer records to CSV`,
    targetEntity: 'Customer',
  });

  const headers = [
    'Customer ID',
    'Customer Code',
    'Full Name',
    'Email',
    'Phone',
    'Total Orders',
    'Total Spent',
    'Loyalty Points',
    'Last Order Date',
    'Status',
    'Registered At',
  ];

  const rows = items.map((c) => [
    c.id,
    c.customerCode || '',
    c.fullName,
    c.email || '',
    c.phone,
    c.totalOrders,
    c.totalSpent,
    c.loyaltyPoints,
    c.lastOrderDate ? new Date(c.lastOrderDate).toISOString() : '',
    c.isActive ? 'ACTIVE' : 'INACTIVE',
    c.createdAt ? new Date(c.createdAt).toISOString() : '',
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
};

const getMyProfile = async (userId, customerId) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const customer = await prisma.customer.findFirst({
    where: { id: customerId, userId, deletedAt: null },
    include: {
      addresses: { orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] },
      user: { select: { id: true, email: true, phone: true, avatarUrl: true, lastLoginAt: true, notificationPreferences: true } },
    },
  });
  if (!customer) throw new AppError('Customer profile not found', 404);
  return {
    id: customer.id,
    userId: customer.userId,
    customerCode: customer.customerCode,
    fullName: customer.fullName,
    email: customer.email || customer.user?.email || null,
    phone: customer.phone,
    profileImage: customer.profileImage || customer.user?.avatarUrl || null,
    dateOfBirth: customer.dateOfBirth || null,
    communicationPreferences:
      customer.communicationPreferences && Object.keys(customer.communicationPreferences).length > 0
        ? customer.communicationPreferences
        : customer.user?.notificationPreferences || {},
    loyaltyPoints: customer.loyaltyPoints,
    creditBalance: Number(customer.creditBalance || 0),
    isActive: customer.isActive,
    addresses: customer.addresses,
    lastLoginAt: customer.user?.lastLoginAt || null,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
  };
};

const updateMyProfile = async (userId, customerId, payload) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const existing = await prisma.customer.findFirst({
    where: { id: customerId, userId, deletedAt: null },
  });
  if (!existing) throw new AppError('Customer profile not found', 404);

  const normalizedEmail = payload.email !== undefined ? normalizeEmail(payload.email) : undefined;
  const normalizedPhone = payload.phone !== undefined ? normalizePhone(payload.phone) : undefined;

  if (normalizedEmail !== undefined && normalizedEmail !== existing.email) {
    if (!normalizedEmail) throw new AppError('Email cannot be empty', 400);
    const dupUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (dupUser && dupUser.id !== userId) throw new AppError('Email is already in use', 409);
    const dupCust = await prisma.customer.findFirst({
      where: { email: normalizedEmail, deletedAt: null, id: { not: customerId } },
    });
    if (dupCust) throw new AppError('Email is already in use', 409);
  }

  if (normalizedPhone !== undefined && normalizedPhone !== existing.phone) {
    if (!normalizedPhone) throw new AppError('Phone number cannot be empty', 400);
    const dupUser = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (dupUser && dupUser.id !== userId) throw new AppError('Mobile number is already in use', 409);
    const dupCust = await prisma.customer.findUnique({ where: { phone: normalizedPhone } });
    if (dupCust && dupCust.id !== customerId) throw new AppError('Mobile number is already in use', 409);
  }

  await prisma.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id: customerId },
      data: {
        ...(payload.fullName !== undefined ? { fullName: String(payload.fullName).trim() } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
        ...(payload.profileImage !== undefined ? { profileImage: payload.profileImage || null } : {}),
        ...(payload.dateOfBirth !== undefined
          ? { dateOfBirth: payload.dateOfBirth ? new Date(payload.dateOfBirth) : null }
          : {}),
        ...(payload.communicationPreferences !== undefined
          ? { communicationPreferences: payload.communicationPreferences }
          : {}),
      },
    });

    await tx.user.update({
      where: { id: userId },
      data: {
        ...(payload.fullName !== undefined ? { fullName: String(payload.fullName).trim() } : {}),
        ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        ...(normalizedPhone !== undefined ? { phone: normalizedPhone } : {}),
        ...(payload.profileImage !== undefined ? { avatarUrl: payload.profileImage || null } : {}),
        ...(payload.communicationPreferences !== undefined
          ? { notificationPreferences: payload.communicationPreferences }
          : {}),
      },
    });
  });

  return getMyProfile(userId, customerId);
};

const getMyLoyalty = async (customerId) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const [customer, transactions] = await Promise.all([
    prisma.customer.findUnique({ where: { id: customerId }, select: { loyaltyPoints: true } }),
    prisma.loyaltyTransaction.findMany({
      where: { customerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    }),
  ]);
  if (!customer) throw new AppError('Customer profile not found', 404);
  return {
    loyaltyPoints: customer.loyaltyPoints,
    transactions,
  };
};

const getMyAddresses = (customerId) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  return repo.listAddresses(customerId);
};

const addMyAddress = (customerId, payload) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  return repo.addAddress(customerId, payload);
};

const updateMyAddress = async (customerId, addressId, payload) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const updated = await repo.updateAddress(addressId, customerId, payload);
  if (!updated) throw new AppError('Address not found', 404);
  return updated;
};

const setDefaultMyAddress = async (customerId, addressId) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const updated = await repo.setDefaultAddress(addressId, customerId);
  if (!updated) throw new AppError('Address not found', 404);
  return updated;
};

const removeMyAddress = async (customerId, addressId) => {
  if (!customerId) throw new AppError('Customer profile not found', 404);
  const result = await repo.deleteAddress(addressId, customerId);
  if (!result || result.count === 0) throw new AppError('Address not found', 404);
  return result;
};

module.exports = {
  listCustomers,
  getCustomerStats,
  getCustomerById,
  updateCustomer,
  updateCustomerStatus,
  getCustomerAddresses,
  getCustomerOrders,
  getCustomerPurchaseHistory,
  getCustomerLoyalty,
  getCustomerLoyaltyTransactions,
  getCustomerActivity,
  exportCustomersCsv,
  getMyProfile,
  updateMyProfile,
  getMyLoyalty,
  getMyAddresses,
  addMyAddress,
  updateMyAddress,
  setDefaultMyAddress,
  removeMyAddress,
};
