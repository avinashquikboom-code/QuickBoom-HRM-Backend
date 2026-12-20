const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/attributes.repository');

const listAttributes = () => repo.listAttributes();

const createAttribute = async (payload, actorId) => {
  const code = (payload.code || payload.name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
  const created = await repo.createAttribute({
    code,
    name: payload.name,
    type: payload.type || 'SELECT',
    isActive: payload.isActive ?? true,
    ...(Array.isArray(payload.values) && payload.values.length
      ? { values: { create: payload.values } }
      : {}),
  });
  await auditLogService.record({
    actorId,
    action: 'PRODUCT_ATTRIBUTE_CREATED',
    module: 'Products',
    entityType: 'ProductAttribute',
    entityId: created.id,
    description: `Created attribute "${created.name}"`,
    afterData: created,
  });
  return created;
};

const updateAttribute = (id, payload) => repo.updateAttribute(id, payload);

const deleteAttribute = async (id) => {
  const attr = await prisma.productAttribute.findUnique({ where: { id } });
  if (!attr) throw new AppError('Attribute not found', 404);
  if (attr.isSystem) throw new AppError('System attributes (size, color) cannot be deleted', 400);
  await repo.deleteAttribute(id);
};

const listValuesByCode = async (code) => {
  const attr = await repo.findAttributeByCode(code);
  return attr ? attr.values : [];
};

const createValueByCode = async (code, payload, actorId) => {
  const attr = await repo.findAttributeByCode(code);
  if (!attr) throw new AppError(`Attribute "${code}" not found`, 404);
  const created = await repo.createAttributeValue({
    attributeId: attr.id,
    label: payload.label,
    value: payload.value || payload.label,
    colorHex: payload.colorHex || null,
    displayOrder: payload.displayOrder ?? 0,
    isActive: payload.isActive ?? true,
  });
  await auditLogService.record({
    actorId,
    action: `ATTRIBUTE_${code.toUpperCase()}_CREATED`,
    module: 'Products',
    entityType: 'ProductAttributeValue',
    entityId: created.id,
    description: `Created ${code} value "${created.label}"`,
    afterData: created,
  });
  return created;
};

const updateValue = async (id, payload, actorId) => {
  const existing = await repo.findAttributeValueById(id);
  if (!existing) throw new AppError('Attribute value not found', 404);
  const updated = await repo.updateAttributeValue(id, payload);
  await auditLogService.record({
    actorId,
    action: 'ATTRIBUTE_VALUE_UPDATED',
    module: 'Products',
    entityType: 'ProductAttributeValue',
    entityId: updated.id,
    description: `Updated ${existing.attribute.code} value "${updated.label}"`,
    beforeData: existing,
    afterData: updated,
    useDiff: true,
  });
  return updated;
};

const deleteValue = async (id, actorId) => {
  const existing = await repo.findAttributeValueById(id);
  if (!existing) throw new AppError('Attribute value not found', 404);

  if (existing.attribute.code === 'size') {
    const inUse = await prisma.productVariant.count({
      where: { size: existing.value, deletedAt: null },
    });
    if (inUse > 0) {
      throw new AppError(`Cannot delete size "${existing.label}" used by ${inUse} active variant(s)`, 400);
    }
  } else if (existing.attribute.code === 'color') {
    const inUse = await prisma.productVariant.count({
      where: { color: existing.value, deletedAt: null },
    });
    if (inUse > 0) {
      throw new AppError(`Cannot delete color "${existing.label}" used by ${inUse} active variant(s)`, 400);
    }
  }

  await repo.deleteAttributeValue(id);
  await auditLogService.record({
    actorId,
    action: 'ATTRIBUTE_VALUE_DELETED',
    module: 'Products',
    entityType: 'ProductAttributeValue',
    entityId: id,
    description: `Deleted ${existing.attribute.code} value "${existing.label}"`,
  });
};

module.exports = {
  listAttributes,
  createAttribute,
  updateAttribute,
  deleteAttribute,
  listValuesByCode,
  createValueByCode,
  updateValue,
  deleteValue,
};
