const { prisma } = require('../../../common/config/database');
const {
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_GATEWAYS,
} = require('../constants/store-settings.constants');

const ensurePaymentDefaults = async () => {
  const methodCount = await prisma.paymentMethodConfig.count();
  if (methodCount === 0) {
    for (const m of DEFAULT_PAYMENT_METHODS) {
      await prisma.paymentMethodConfig.upsert({
        where: { code: m.code },
        create: m,
        update: {},
      });
    }
  }
  const gwCount = await prisma.paymentGatewayConfig.count();
  if (gwCount === 0) {
    for (const g of DEFAULT_GATEWAYS) {
      await prisma.paymentGatewayConfig.upsert({
        where: { code: g.code },
        create: g,
        update: {},
      });
    }
  }
};

const listPaymentMethods = async () => {
  await ensurePaymentDefaults();
  return prisma.paymentMethodConfig.findMany({ orderBy: { displayOrder: 'asc' } });
};

const findPaymentMethodById = (id) =>
  prisma.paymentMethodConfig.findUnique({ where: { id } });

const updatePaymentMethod = (id, data) =>
  prisma.paymentMethodConfig.update({ where: { id }, data });

const listGateways = async () => {
  await ensurePaymentDefaults();
  return prisma.paymentGatewayConfig.findMany({ orderBy: { code: 'asc' } });
};

const findGatewayByIdOrCode = async (idOrCode) => {
  await ensurePaymentDefaults();
  return prisma.paymentGatewayConfig.findFirst({
    where: { OR: [{ id: idOrCode }, { code: idOrCode }] },
  });
};

const updateGateway = (id, data) =>
  prisma.paymentGatewayConfig.update({ where: { id }, data });

const getOrCreateGstConfig = async () => {
  let row = await prisma.gstConfig.findUnique({ where: { id: 'default' } });
  if (!row) {
    row = await prisma.gstConfig.create({ data: { id: 'default' } });
  }
  return row;
};

const upsertGstConfig = (data) =>
  prisma.gstConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...data },
    update: data,
  });

module.exports = {
  listPaymentMethods,
  findPaymentMethodById,
  updatePaymentMethod,
  listGateways,
  findGatewayByIdOrCode,
  updateGateway,
  getOrCreateGstConfig,
  upsertGstConfig,
};
