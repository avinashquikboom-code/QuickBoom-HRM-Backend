const { prisma } = require('../../../common/config/database');

const listActiveBanners = ({ placement, take = 10 } = {}) => {
  const now = new Date();
  return prisma.banner.findMany({
    where: {
      isActive: true,
      ...(placement ? { placement: String(placement) } : {}),
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
    },
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    take,
  });
};

const listActiveCampaigns = () =>
  prisma.campaign.findMany({
    where: { isActive: true },
    orderBy: [{ priority: 'desc' }, { startDate: 'desc' }],
    include: { banners: true },
  });

const createCampaign = (data) => prisma.campaign.create({ data });
const createBanner = (data) => prisma.banner.create({ data });

module.exports = { listActiveBanners, listActiveCampaigns, createCampaign, createBanner };
