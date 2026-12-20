const { prisma } = require('../../../common/config/database');

const RETURN_INCLUDE = {
  order: {
    select: {
      id: true,
      orderNumber: true,
      createdAt: true,
      grandTotal: true,
      paymentStatus: true,
      status: true,
      customer: { select: { id: true, fullName: true, email: true, phone: true, userId: true } },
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
    },
  },
  items: true,
  refunds: true,
};

const listReturns = async ({ where, skip, limit, sortOrder = 'desc' }) => {
  const [items, total] = await Promise.all([
    prisma.returnRequest.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: sortOrder === 'asc' ? 'asc' : 'desc' },
      include: RETURN_INCLUDE,
    }),
    prisma.returnRequest.count({ where }),
  ]);
  return { items, total };
};

const getStats = async () => {
  const [
    totalRequests,
    pendingRequests,
    approvedReturns,
    rejectedReturns,
    refundPending,
    refundCompleted,
    refundedAgg,
  ] = await Promise.all([
    prisma.returnRequest.count(),
    prisma.returnRequest.count({ where: { status: { in: ['REQUESTED', 'UNDER_REVIEW'] } } }),
    prisma.returnRequest.count({
      where: { status: { in: ['APPROVED', 'PICKUP_SCHEDULED', 'PICKED_UP', 'RECEIVED', 'INSPECTED', 'COMPLETED', 'REFUNDED'] } },
    }),
    prisma.returnRequest.count({ where: { status: 'REJECTED' } }),
    prisma.refund.count({ where: { status: { in: ['PENDING', 'PROCESSING'] } } }),
    prisma.refund.count({ where: { status: 'COMPLETED' } }),
    prisma.refund.aggregate({ where: { status: 'COMPLETED' }, _sum: { refundAmount: true } }),
  ]);

  return {
    totalRequests,
    pendingRequests,
    approvedReturns,
    rejectedReturns,
    refundPending,
    refundCompleted,
    totalRefundedAmount: Number(refundedAgg._sum.refundAmount || 0),
  };
};

const findById = (id) =>
  prisma.returnRequest.findUnique({
    where: { id },
    include: RETURN_INCLUDE,
  });

const updateReturn = (id, data) =>
  prisma.returnRequest.update({
    where: { id },
    data,
    include: RETURN_INCLUDE,
  });

module.exports = {
  listReturns,
  getStats,
  findById,
  updateReturn,
};
