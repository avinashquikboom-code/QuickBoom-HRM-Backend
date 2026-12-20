const { prisma } = require('../../../common/config/database');

const listRefunds = async ({ where, skip, limit }) => {
  const [items, total] = await Promise.all([
    prisma.refund.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        returnRequest: { select: { id: true, status: true, reason: true, orderId: true } },
      },
    }),
    prisma.refund.count({ where }),
  ]);
  return { items, total };
};

const getStats = async () => {
  const [total, pending, processing, completed, failed, sumCompleted] = await Promise.all([
    prisma.refund.count(),
    prisma.refund.count({ where: { status: 'PENDING' } }),
    prisma.refund.count({ where: { status: 'PROCESSING' } }),
    prisma.refund.count({ where: { status: 'COMPLETED' } }),
    prisma.refund.count({ where: { status: 'FAILED' } }),
    prisma.refund.aggregate({ where: { status: 'COMPLETED' }, _sum: { refundAmount: true } }),
  ]);
  return {
    total,
    pending,
    processing,
    completed,
    failed,
    totalRefundedAmount: Number(sumCompleted._sum.refundAmount || 0),
  };
};

const findById = (id) =>
  prisma.refund.findUnique({
    where: { id },
    include: { returnRequest: true },
  });

const findByIdempotencyKey = (idempotencyKey) =>
  idempotencyKey ? prisma.refund.findUnique({ where: { idempotencyKey } }) : null;

const createRefund = (data) => prisma.refund.create({ data });
const updateRefund = (id, data) => prisma.refund.update({ where: { id }, data });

module.exports = {
  listRefunds,
  getStats,
  findById,
  findByIdempotencyKey,
  createRefund,
  updateRefund,
};
