const { prisma } = require('../../../common/config/database');

const REVIEW_INCLUDE = {
  product: {
    select: {
      id: true,
      name: true,
      skuPrefix: true,
      images: true,
      averageRating: true,
      approvedReviewCount: true,
    },
  },
};

const listReviews = async ({ where, skip, limit, sortOrder = 'desc' }) => {
  const [items, total] = await Promise.all([
    prisma.review.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: sortOrder === 'asc' ? 'asc' : 'desc' },
      include: REVIEW_INCLUDE,
    }),
    prisma.review.count({ where }),
  ]);
  return { items, total };
};

const getStats = async () => {
  const [totalReviews, pendingReviews, approvedReviews, rejectedReviews, flaggedReviews, avgAgg] =
    await Promise.all([
      prisma.review.count(),
      prisma.review.count({ where: { status: 'PENDING' } }),
      prisma.review.count({ where: { status: 'APPROVED' } }),
      prisma.review.count({ where: { status: 'REJECTED' } }),
      prisma.review.count({ where: { status: 'FLAGGED' } }),
      prisma.review.aggregate({ where: { status: 'APPROVED' }, _avg: { rating: true } }),
    ]);

  return {
    totalReviews,
    pendingReviews,
    approvedReviews,
    rejectedReviews,
    flaggedReviews,
    averageRating: Number(Number(avgAgg._avg.rating || 0).toFixed(2)),
  };
};

const findById = (id) =>
  prisma.review.findUnique({
    where: { id },
    include: REVIEW_INCLUDE,
  });

module.exports = {
  REVIEW_INCLUDE,
  listReviews,
  getStats,
  findById,
};
