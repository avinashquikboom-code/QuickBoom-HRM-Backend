const { prisma } = require('../../../common/config/database');

const getOrCreateStoreConfig = async () => {
  let row = await prisma.storeConfig.findUnique({ where: { id: 'default' } });
  if (!row) {
    row = await prisma.storeConfig.create({ data: { id: 'default' } });
  }
  return row;
};

const upsertStoreConfig = (data) =>
  prisma.storeConfig.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...data },
    update: data,
  });

module.exports = {
  getOrCreateStoreConfig,
  upsertStoreConfig,
};
