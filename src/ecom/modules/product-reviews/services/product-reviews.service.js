const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const { ALLOWED_REVIEW_TRANSITIONS } = require('../constants/product-reviews.constants');
const repo = require('../repositories/product-reviews.repository');

const buildWhere = (query = {}) => {
  const where = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.rating ? { rating: Number(query.rating) } : {}),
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
      { authorName: { contains: q, mode: 'insensitive' } },
      { title: { contains: q, mode: 'insensitive' } },
      { comment: { contains: q, mode: 'insensitive' } },
      { product: { name: { contains: q, mode: 'insensitive' } } },
    ];
  }

  return where;
};

const listReviews = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = buildWhere(query);
  const { items, total } = await repo.listReviews({
    where,
    skip,
    limit,
    sortOrder: query.sortOrder,
  });
  return {
    items: items.map((r) => ({
      ...r,
      allowedTransitions: ALLOWED_REVIEW_TRANSITIONS[r.status] || [],
    })),
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getReviewStats = () => repo.getStats();

const getReviewById = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Review not found', 404);
  return {
    ...item,
    allowedTransitions: ALLOWED_REVIEW_TRANSITIONS[item.status] || [],
  };
};

const syncProductRatingTx = async (tx, productId) => {
  const agg = await tx.review.aggregate({
    where: { productId, status: 'APPROVED' },
    _avg: { rating: true },
    _count: { id: true },
  });
  await tx.product.update({
    where: { id: productId },
    data: {
      averageRating: Number(Number(agg._avg.rating || 0).toFixed(2)),
      approvedReviewCount: agg._count.id || 0,
    },
  });
};

const moderateReview = async (id, nextStatus, { adminNotes, isFeatured } = {}, actorId) => {
  const existing = await repo.findById(id);
  if (!existing) throw new AppError('Review not found', 404);

  if (nextStatus === existing.status && adminNotes === undefined && isFeatured === undefined) {
    return existing;
  }

  const allowed = ALLOWED_REVIEW_TRANSITIONS[existing.status] || [];
  if (nextStatus !== existing.status && !allowed.includes(nextStatus)) {
    throw new AppError(`Invalid review transition from ${existing.status} to ${nextStatus}`, 400);
  }

  const history = Array.isArray(existing.moderationHistory) ? [...existing.moderationHistory] : [];
  history.push({
    from: existing.status,
    to: nextStatus,
    notes: adminNotes || null,
    moderatedBy: actorId || null,
    moderatedAt: new Date().toISOString(),
  });

  const updated = await prisma.$transaction(async (tx) => {
    await tx.review.update({
      where: { id },
      data: {
        status: nextStatus,
        ...(adminNotes !== undefined ? { adminNotes } : {}),
        ...(typeof isFeatured === 'boolean' ? { isFeatured } : {}),
        moderatedBy: actorId || null,
        moderatedAt: new Date(),
        moderationHistory: history,
      },
    });

    await syncProductRatingTx(tx, existing.productId);

    return tx.review.findUnique({
      where: { id },
      include: repo.REVIEW_INCLUDE,
    });
  });

  await auditLogService.record({
    actorId,
    action: `REVIEW_${nextStatus}`,
    module: 'Reviews',
    entityType: 'Review',
    entityId: updated.id,
    description: `Moderated review ${updated.id} (${existing.status} -> ${nextStatus}) for product "${existing.product?.name || existing.productId}"`,
    beforeData: { status: existing.status },
    afterData: { status: nextStatus, adminNotes: updated.adminNotes },
    useDiff: true,
  });

  return {
    ...updated,
    allowedTransitions: ALLOWED_REVIEW_TRANSITIONS[updated.status] || [],
  };
};

const getReviewHistory = async (id) => {
  const item = await repo.findById(id);
  if (!item) throw new AppError('Review not found', 404);
  return item.moderationHistory || [];
};

module.exports = {
  listReviews,
  getReviewStats,
  getReviewById,
  moderateReview,
  getReviewHistory,
};
