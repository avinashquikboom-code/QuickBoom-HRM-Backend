const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const notificationsModule = require('../../notifications');
const { ALLOWED_RETURN_TRANSITIONS } = require('../constants/returns.constants');
const repo = require('../repositories/returns.repository');

const buildWhere = (query = {}) => {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.reason ? { reason: { contains: String(query.reason), mode: 'insensitive' } } : {}),
    ...(query.refundStatus ? { refunds: { some: { status: query.refundStatus } } } : {}),
  };

  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { id: { contains: q, mode: 'insensitive' } },
      { reason: { contains: q, mode: 'insensitive' } },
      { order: { orderNumber: { contains: q, mode: 'insensitive' } } },
      { order: { customer: { fullName: { contains: q, mode: 'insensitive' } } } },
      { order: { customer: { email: { contains: q, mode: 'insensitive' } } } },
      { order: { items: { some: { productName: { contains: q, mode: 'insensitive' } } } } },
    ];
  }

  return where;
};

const listReturns = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = buildWhere(query);
  const { items, total } = await repo.listReturns({
    where,
    skip,
    limit,
    sortOrder: query.sortOrder,
  });
  return {
    items: items.map((r) => ({
      ...r,
      allowedTransitions: ALLOWED_RETURN_TRANSITIONS[r.status] || [],
    })),
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getReturnStats = () => repo.getStats();

const getReturnById = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Return request not found', 404);
  return {
    ...item,
    allowedTransitions: ALLOWED_RETURN_TRANSITIONS[item.status] || [],
  };
};

const transitionStatus = async (id, nextStatus, { adminNotes, note, pickupScheduledAt, refundAmount } = {}, actorId) => {
  const existing = await repo.findById(id);
  if (!existing) throw new AppError('Return request not found', 404);

  const allowed = ALLOWED_RETURN_TRANSITIONS[existing.status] || [];
  if (nextStatus !== existing.status && !allowed.includes(nextStatus)) {
    throw new AppError(`Invalid return status transition from ${existing.status} to ${nextStatus}`, 400);
  }

  const history = Array.isArray(existing.statusHistory) ? [...existing.statusHistory] : [];
  history.push({
    from: existing.status,
    to: nextStatus,
    note: note || adminNotes || null,
    actorId: actorId || null,
    changedAt: new Date().toISOString(),
  });

  const now = new Date();
  const updateData = {
    status: nextStatus,
    statusHistory: history,
    ...(adminNotes !== undefined ? { adminNotes } : {}),
    ...(refundAmount !== undefined ? { refundAmount } : {}),
    reviewedBy: actorId || existing.reviewedBy,
    reviewedAt: now,
    ...(nextStatus === 'PICKUP_SCHEDULED' ? { pickupScheduledAt: pickupScheduledAt ? new Date(pickupScheduledAt) : now } : {}),
    ...(nextStatus === 'RECEIVED' ? { receivedAt: now } : {}),
    ...(nextStatus === 'INSPECTED' ? { inspectedAt: now } : {}),
  };

  const updated = await repo.updateReturn(id, updateData);

  await auditLogService.record({
    actorId,
    action: `RETURN_${nextStatus}`,
    module: 'Returns',
    entityType: 'ReturnRequest',
    entityId: updated.id,
    description: `Return ${updated.id} transitioned ${existing.status} -> ${nextStatus}`,
    beforeData: { status: existing.status },
    afterData: { status: nextStatus, adminNotes: updated.adminNotes },
    useDiff: true,
  });

  const customerUserId = existing.order?.customer?.userId;
  if (customerUserId) {
    await notificationsModule.services.dispatch({
      userId: customerUserId,
      title: `Return Request ${nextStatus.replace(/_/g, ' ')}`,
      body: `Your return for order ${existing.order.orderNumber} is now ${nextStatus.replace(/_/g, ' ')}.`,
      type: 'RETURN_UPDATE',
      data: { returnId: updated.id, orderId: existing.orderId, status: nextStatus },
    });
  }

  return {
    ...updated,
    allowedTransitions: ALLOWED_RETURN_TRANSITIONS[updated.status] || [],
  };
};

const requestInformation = async (id, { adminNotes, note }, actorId) => {
  const existing = await repo.findById(id);
  if (!existing) throw new AppError('Return request not found', 404);
  const msg = note || adminNotes || 'Additional information requested by Hopkid support.';
  const updated = await transitionStatus(id, 'UNDER_REVIEW', { adminNotes: msg, note: msg }, actorId);
  return updated;
};

const getReturnHistory = async (id) => {
  const existing = await repo.findById(id);
  if (!existing) throw new AppError('Return request not found', 404);
  return existing.statusHistory || [];
};

module.exports = {
  listReturns,
  getReturnStats,
  getReturnById,
  transitionStatus,
  requestInformation,
  getReturnHistory,
};
