const { prisma } = require('../../../common/config/database');

const getSalesAggregates = () =>
  Promise.all([
    prisma.order.aggregate({
      where: { status: { not: 'CANCELLED' } },
      _count: { id: true },
      _sum: { grandTotal: true, taxTotal: true, discountTotal: true },
    }),
    prisma.order.groupBy({
      by: ['channel'],
      where: { status: { not: 'CANCELLED' } },
      _count: { id: true },
      _sum: { grandTotal: true },
    }),
  ]);

const getInventorySnapshot = () =>
  prisma.inventory.findMany({
    include: { variant: { select: { costPrice: true, sellingPrice: true } } },
  });

module.exports = { getSalesAggregates, getInventorySnapshot };
