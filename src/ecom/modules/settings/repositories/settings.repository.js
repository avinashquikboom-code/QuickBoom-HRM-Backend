const { prisma } = require('../../../common/config/database');

const findByGroup = (group) => prisma.systemSetting.findMany({ where: { group } });

const upsertSetting = (key, value, group) =>
  prisma.systemSetting.upsert({
    where: { key },
    update: { value, group },
    create: { key, value, group },
  });

module.exports = { findByGroup, upsertSetting };
