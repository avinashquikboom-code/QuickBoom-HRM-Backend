const { prisma } = require('../../../common/config/database');

const findOpenSessionByOperator = (operatorId) =>
  prisma.posSession.findFirst({ where: { operatorId, status: 'OPEN' } });

const findOpenSessionById = (id) =>
  prisma.posSession.findFirst({ where: { id, status: 'OPEN' } });

const createSession = (data) => prisma.posSession.create({ data });

const closeSession = (id, closingCash) =>
  prisma.posSession.update({
    where: { id },
    data: { closingCash, status: 'CLOSED', closedAt: new Date() },
  });

const findOrCreatePosSale = async ({ sessionId, orderId, referenceNo }) => {
  const existing = await prisma.posSale.findUnique({ where: { orderId } });
  if (existing) return existing;
  return prisma.posSale.create({
    data: { sessionId, orderId, referenceNo: referenceNo || null },
  });
};

const listSales = (take = 50) =>
  prisma.posSale.findMany({
    take,
    orderBy: { createdAt: 'desc' },
    include: {
      order: { include: { items: true, invoice: true } },
      session: { select: { id: true, warehouseId: true, operatorId: true } },
    },
  });

module.exports = {
  findOpenSessionByOperator,
  findOpenSessionById,
  createSession,
  closeSession,
  findOrCreatePosSale,
  listSales,
};
