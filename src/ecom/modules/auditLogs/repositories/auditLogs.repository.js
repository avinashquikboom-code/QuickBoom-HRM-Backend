const { prisma } = require('../../../common/config/database');
const { SORTABLE_FIELDS } = require('../constants/auditLogs.constants');

const buildWhere = (filters = {}) => {
  const where = {};

  if (filters.module) {
    where.module = filters.module;
  }
  if (filters.action) {
    where.action = { contains: filters.action, mode: 'insensitive' };
  }
  if (filters.status) {
    where.status = filters.status;
  }
  if (filters.actorUserId) {
    where.OR = [{ actorUserId: filters.actorUserId }, { actorId: filters.actorUserId }];
  }
  if (filters.entityType) {
    where.entityType = filters.entityType;
  }
  if (filters.startDate || filters.endDate) {
    where.createdAt = {};
    if (filters.startDate) {
      where.createdAt.gte = new Date(filters.startDate);
    }
    if (filters.endDate) {
      where.createdAt.lte = new Date(filters.endDate);
    }
  }
  if (filters.search) {
    const q = filters.search.trim();
    if (q) {
      where.AND = [
        ...(where.AND || []),
        {
          OR: [
            { id: { contains: q, mode: 'insensitive' } },
            { actorUserId: { contains: q, mode: 'insensitive' } },
            { actorNameSnapshot: { contains: q, mode: 'insensitive' } },
            { actorEmailSnapshot: { contains: q, mode: 'insensitive' } },
            { requestId: { contains: q, mode: 'insensitive' } },
            { action: { contains: q, mode: 'insensitive' } },
            { module: { contains: q, mode: 'insensitive' } },
            { description: { contains: q, mode: 'insensitive' } },
            { entityType: { contains: q, mode: 'insensitive' } },
            { entityId: { contains: q, mode: 'insensitive' } },
            { ipAddress: { contains: q, mode: 'insensitive' } },
          ],
        },
      ];
    }
  }

  return where;
};

const listLogs = async ({ filters, skip, limit, sortBy = 'createdAt', sortOrder = 'desc' }) => {
  const where = buildWhere(filters);
  const safeSortBy = SORTABLE_FIELDS.includes(sortBy) ? sortBy : 'createdAt';
  const safeOrder = sortOrder === 'asc' ? 'asc' : 'desc';

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      skip,
      take: limit,
      orderBy: { [safeSortBy]: safeOrder },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return { items, total };
};

const findById = (id) =>
  prisma.auditLog.findUnique({
    where: { id },
  });

const findForExport = ({ filters, limit = 5000 }) => {
  const where = buildWhere(filters);
  return prisma.auditLog.findMany({
    where,
    take: limit,
    orderBy: { createdAt: 'desc' },
  });
};

const getStats = async ({ startDate, endDate }) => {
  const dateWhere = {};
  if (startDate || endDate) {
    dateWhere.createdAt = {};
    if (startDate) dateWhere.createdAt.gte = new Date(startDate);
    if (endDate) dateWhere.createdAt.lte = new Date(endDate);
  }

  const [
    totalActivities,
    userLogins,
    createOperations,
    updateOperations,
    deleteOperations,
    securityEvents,
    failedOperations,
    distinctModules,
  ] = await Promise.all([
    prisma.auditLog.count({ where: dateWhere }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        action: { in: ['LOGIN', 'LOGIN_SUCCESS', 'LOGIN_FAILURE'] },
      },
    }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        OR: [{ action: 'CREATE' }, { action: { endsWith: '_CREATED' } }],
      },
    }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        OR: [
          { action: 'UPDATE' },
          { action: { endsWith: '_UPDATED' } },
          { action: { endsWith: '_CHANGED' } },
          { action: { endsWith: '_CONFIGURED' } },
        ],
      },
    }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        OR: [
          { action: 'DELETE' },
          { action: { endsWith: '_DELETED' } },
          { action: { endsWith: '_ARCHIVED' } },
          { action: 'DATA_RESET_EXECUTED' },
        ],
      },
    }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        OR: [
          { module: 'Authentication' },
          { module: 'Users & Roles' },
          { action: { contains: 'PASSWORD' } },
          { action: { contains: 'SESSION' } },
          { action: { contains: 'PERMISSION' } },
          { action: { contains: 'ROLE' } },
        ],
      },
    }),
    prisma.auditLog.count({
      where: {
        ...dateWhere,
        status: 'FAILURE',
      },
    }),
    prisma.auditLog.findMany({
      distinct: ['module'],
      select: { module: true },
      orderBy: { module: 'asc' },
    }),
  ]);

  return {
    totalActivities,
    userLogins,
    createOperations,
    updateOperations,
    deleteOperations,
    securityEvents,
    failedOperations,
    modules: distinctModules.map((m) => m.module).filter(Boolean),
  };
};

const getFilterOptions = async () => {
  const [distinctModules, distinctActions, distinctActors, adminUsers] = await Promise.all([
    prisma.auditLog.findMany({
      distinct: ['module'],
      select: { module: true },
      orderBy: { module: 'asc' },
    }),
    prisma.auditLog.findMany({
      distinct: ['action'],
      select: { action: true },
      orderBy: { action: 'asc' },
    }),
    prisma.auditLog.findMany({
      where: { actorUserId: { not: null } },
      distinct: ['actorUserId'],
      select: { actorUserId: true, actorNameSnapshot: true, actorEmailSnapshot: true },
    }),
    prisma.user.findMany({
      where: { deletedAt: null, role: { code: { not: 'CUSTOMER' } } },
      select: { id: true, fullName: true, email: true },
      orderBy: { fullName: 'asc' },
      take: 100,
    }),
  ]);

  const userMap = new Map();
  for (const u of adminUsers) {
    userMap.set(u.id, { id: u.id, name: u.fullName, email: u.email });
  }
  for (const a of distinctActors) {
    if (a.actorUserId && !userMap.has(a.actorUserId)) {
      userMap.set(a.actorUserId, {
        id: a.actorUserId,
        name: a.actorNameSnapshot || 'Unknown User',
        email: a.actorEmailSnapshot || '',
      });
    }
  }

  return {
    modules: distinctModules.map((m) => m.module).filter(Boolean),
    actions: distinctActions.map((a) => a.action).filter(Boolean),
    statuses: ['SUCCESS', 'FAILURE'],
    users: Array.from(userMap.values()),
  };
};

module.exports = {
  listLogs,
  findById,
  findForExport,
  getStats,
  getFilterOptions,
};
