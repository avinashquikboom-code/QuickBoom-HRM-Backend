const { prisma } = require('../../../common/config/database');

const DEFAULT_ATTRIBUTES = [
  {
    code: 'size',
    name: 'Size',
    type: 'SELECT',
    isSystem: true,
    values: [
      { label: 'Newborn', value: 'Newborn', displayOrder: 1 },
      { label: '0-3 Months', value: '0-3M', displayOrder: 2 },
      { label: '3-6 Months', value: '3-6M', displayOrder: 3 },
      { label: '6-12 Months', value: '6-12M', displayOrder: 4 },
      { label: 'S', value: 'S', displayOrder: 5 },
      { label: 'M', value: 'M', displayOrder: 6 },
      { label: 'L', value: 'L', displayOrder: 7 },
      { label: 'XL', value: 'XL', displayOrder: 8 },
    ],
  },
  {
    code: 'color',
    name: 'Color',
    type: 'COLOR',
    isSystem: true,
    values: [
      { label: 'Red', value: 'Red', colorHex: '#DC2626', displayOrder: 1 },
      { label: 'Blue', value: 'Blue', colorHex: '#2563EB', displayOrder: 2 },
      { label: 'Green', value: 'Green', colorHex: '#16A34A', displayOrder: 3 },
      { label: 'Black', value: 'Black', colorHex: '#171717', displayOrder: 4 },
      { label: 'White', value: 'White', colorHex: '#FFFFFF', displayOrder: 5 },
      { label: 'Mint', value: 'Mint', colorHex: '#3C9F89', displayOrder: 6 },
    ],
  },
];

const ensureDefaultAttributes = async () => {
  const count = await prisma.productAttribute.count();
  if (count === 0) {
    for (const attr of DEFAULT_ATTRIBUTES) {
      await prisma.productAttribute.upsert({
        where: { code: attr.code },
        create: {
          code: attr.code,
          name: attr.name,
          type: attr.type,
          isSystem: attr.isSystem,
          values: { create: attr.values },
        },
        update: {},
      });
    }
  }
};

const listAttributes = async () => {
  await ensureDefaultAttributes();
  return prisma.productAttribute.findMany({
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: {
      values: { orderBy: [{ displayOrder: 'asc' }, { label: 'asc' }] },
    },
  });
};

const findAttributeByCode = async (code) => {
  await ensureDefaultAttributes();
  return prisma.productAttribute.findUnique({
    where: { code },
    include: {
      values: { orderBy: [{ displayOrder: 'asc' }, { label: 'asc' }] },
    },
  });
};

const createAttribute = (data) =>
  prisma.productAttribute.create({
    data,
    include: { values: true },
  });

const updateAttribute = (id, data) =>
  prisma.productAttribute.update({
    where: { id },
    data,
    include: { values: { orderBy: { displayOrder: 'asc' } } },
  });

const deleteAttribute = (id) =>
  prisma.productAttribute.delete({ where: { id } });

const createAttributeValue = (data) =>
  prisma.productAttributeValue.create({ data });

const updateAttributeValue = (id, data) =>
  prisma.productAttributeValue.update({ where: { id }, data });

const findAttributeValueById = (id) =>
  prisma.productAttributeValue.findUnique({
    where: { id },
    include: { attribute: true },
  });

const deleteAttributeValue = (id) =>
  prisma.productAttributeValue.delete({ where: { id } });

module.exports = {
  listAttributes,
  findAttributeByCode,
  createAttribute,
  updateAttribute,
  deleteAttribute,
  createAttributeValue,
  updateAttributeValue,
  findAttributeValueById,
  deleteAttributeValue,
};
