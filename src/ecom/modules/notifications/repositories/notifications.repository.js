const { prisma } = require('../../../common/config/database');

const listByUser = (userId, take = 50) =>
  prisma.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take,
  });

const markRead = (id, userId) =>
  prisma.notification.updateMany({
    where: { id, userId },
    data: { isRead: true },
  });

module.exports = { listByUser, markRead };
