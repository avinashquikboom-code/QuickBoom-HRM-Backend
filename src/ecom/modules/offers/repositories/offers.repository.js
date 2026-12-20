const { prisma } = require('../../../common/config/database');

const listActiveOffers = (take = 50) =>
  prisma.offer.findMany({
    where: { isActive: true, endsAt: { gte: new Date() } },
    orderBy: { createdAt: 'desc' },
    take,
  });

const createOffer = (data) => prisma.offer.create({ data });

const incrementUsageTx = (tx, offerId) =>
  tx.offer.update({
    where: { id: offerId },
    data: { usedCount: { increment: 1 } },
  });

module.exports = { listActiveOffers, createOffer, incrementUsageTx };
