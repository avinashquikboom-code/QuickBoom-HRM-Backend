const { prisma } = require('../../../common/config/database');
const auditLogService = require('../../../common/audit/auditLog.service');
const {
  PROTECTED_ORDER_STATUSES,
  PROTECTED_PAYMENT_STATUSES,
} = require('../constants/dataReset.constants');

const protectedOrderWhere = {
  OR: [
    { status: { in: PROTECTED_ORDER_STATUSES } },
    { paymentStatus: { in: PROTECTED_PAYMENT_STATUSES } },
    { payments: { some: { status: { in: PROTECTED_PAYMENT_STATUSES } } } },
    { invoice: { isNot: null } },
    { returnRequests: { some: {} } },
  ],
};

const resettableOrderWhere = {
  NOT: protectedOrderWhere,
};

const findRunningOperation = () =>
  prisma.dataResetOperation.findFirst({
    where: { status: 'RUNNING' },
  });

const findByIdempotencyKey = (idempotencyKey) =>
  idempotencyKey
    ? prisma.dataResetOperation.findUnique({ where: { idempotencyKey } })
    : null;

const createOperation = (data) =>
  prisma.dataResetOperation.create({ data });

const updateOperation = (id, data) =>
  prisma.dataResetOperation.update({ where: { id }, data });

const listOperations = async ({ skip = 0, limit = 20 }) => {
  const [items, total] = await Promise.all([
    prisma.dataResetOperation.findMany({
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.dataResetOperation.count(),
  ]);

  const userIds = Array.from(
    new Set(
      items.flatMap((op) => [op.requestedById, op.approvedById]).filter(Boolean)
    )
  );
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, fullName: true, email: true },
      })
    : [];
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]));

  return {
    items: items.map((op) => ({
      ...op,
      requestedBy: userMap[op.requestedById] || { id: op.requestedById, fullName: 'Super Admin', email: '' },
      approvedBy: op.approvedById ? userMap[op.approvedById] || { id: op.approvedById, fullName: 'Super Admin', email: '' } : null,
    })),
    total,
  };
};

const getOperationById = async (id) => {
  const op = await prisma.dataResetOperation.findUnique({ where: { id } });
  if (!op) return null;
  const userIds = [op.requestedById, op.approvedById].filter(Boolean);
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, fullName: true, email: true },
      })
    : [];
  const userMap = Object.fromEntries(users.map((u) => [u.id, u]));
  return {
    ...op,
    requestedBy: userMap[op.requestedById] || { id: op.requestedById, fullName: 'Super Admin', email: '' },
    approvedBy: op.approvedById ? userMap[op.approvedById] || { id: op.approvedById, fullName: 'Super Admin', email: '' } : null,
  };
};

const recordAudit = ({ actorId, action, metadata }) =>
  auditLogService.record({
    actorId: actorId || null,
    action,
    module: 'Data Reset',
    entityType: 'DataResetOperation',
    entityId: metadata?.operationId || metadata?.auditReference || null,
    description: `${action}${metadata?.categories ? ` (${metadata.categories.join(', ')})` : ''}`,
    metadata: metadata || {},
    status: action.includes('FAILED') ? 'FAILURE' : 'SUCCESS',
  });

module.exports = {
  protectedOrderWhere,
  resettableOrderWhere,
  findRunningOperation,
  findByIdempotencyKey,
  createOperation,
  updateOperation,
  listOperations,
  getOperationById,
  recordAudit,
};
