const { prisma } = require('../../../common/config/database');
const {
  DEFAULT_SHIPPING_METHODS,
  DEFAULT_COURIER_PARTNERS,
} = require('../constants/store-settings.constants');

const ensureShippingDefaults = async () => {
  const mCount = await prisma.shippingMethod.count();
  if (mCount === 0) {
    for (const m of DEFAULT_SHIPPING_METHODS) {
      await prisma.shippingMethod.upsert({
        where: { code: m.code },
        create: m,
        update: {},
      });
    }
  }
  const cCount = await prisma.courierPartner.count();
  if (cCount === 0) {
    for (const c of DEFAULT_COURIER_PARTNERS) {
      await prisma.courierPartner.upsert({
        where: { code: c.code },
        create: c,
        update: {},
      });
    }
  }
};

const listZones = async ({ where, skip, limit }) => {
  const [items, total] = await Promise.all([
    prisma.shippingZone.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    }),
    prisma.shippingZone.count({ where }),
  ]);
  return { items, total };
};

const getZoneStats = async () => {
  await ensureShippingDefaults();
  const [totalZones, activeZones, inactiveZones, freeShippingZones, configuredCouriers] =
    await Promise.all([
      prisma.shippingZone.count(),
      prisma.shippingZone.count({ where: { isActive: true } }),
      prisma.shippingZone.count({ where: { isActive: false } }),
      prisma.shippingZone.count({
        where: {
          isActive: true,
          OR: [{ shippingCharge: 0 }, { freeShippingThreshold: { not: null } }],
        },
      }),
      prisma.courierPartner.count({ where: { isEnabled: true } }),
    ]);

  return {
    totalZones,
    activeZones,
    inactiveZones,
    freeShippingZones,
    configuredCouriers,
  };
};

const findZoneById = (id) => prisma.shippingZone.findUnique({ where: { id } });

const findActiveZonesWithPincodes = (excludeId) =>
  prisma.shippingZone.findMany({
    where: {
      isActive: true,
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
    select: { id: true, zoneName: true, pincodes: true, priority: true },
  });

const createZone = (data) => prisma.shippingZone.create({ data });
const updateZone = (id, data) => prisma.shippingZone.update({ where: { id }, data });
const deleteZone = (id) => prisma.shippingZone.delete({ where: { id } });

const listMethods = async () => {
  await ensureShippingDefaults();
  return prisma.shippingMethod.findMany({ orderBy: { createdAt: 'asc' } });
};

const findMethodById = (id) => prisma.shippingMethod.findUnique({ where: { id } });
const findMethodByCode = async (code) => {
  await ensureShippingDefaults();
  return prisma.shippingMethod.findUnique({ where: { code } });
};
const createMethod = (data) => prisma.shippingMethod.create({ data });
const updateMethod = (id, data) => prisma.shippingMethod.update({ where: { id }, data });

const listCouriers = async () => {
  await ensureShippingDefaults();
  return prisma.courierPartner.findMany({ orderBy: { code: 'asc' } });
};

const findCourierByIdOrCode = async (idOrCode) => {
  await ensureShippingDefaults();
  return prisma.courierPartner.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
  });
};

const updateCourier = (id, data) =>
  prisma.courierPartner.update({ where: { id }, data });

module.exports = {
  listZones,
  getZoneStats,
  findZoneById,
  findActiveZonesWithPincodes,
  createZone,
  updateZone,
  deleteZone,
  listMethods,
  findMethodById,
  findMethodByCode,
  createMethod,
  updateMethod,
  listCouriers,
  findCourierByIdOrCode,
  updateCourier,
};
