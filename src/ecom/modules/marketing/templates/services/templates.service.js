const { prisma } = require('../../../../common/config/database');
const AppError = require('../../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');

const ALLOWED_VARIABLES = [
  'customer_name',
  'order_id',
  'order_total',
  'tracking_url',
  'discount_code',
  'campaign_name',
  'store_name',
];

const renderTemplateText = (text = '', sampleData = {}) => {
  if (!text) return '';
  return String(text).replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, key) => {
    if (!ALLOWED_VARIABLES.includes(key)) return match;
    if (sampleData[key] !== undefined && sampleData[key] !== null) {
      return String(sampleData[key]);
    }
    const defaults = {
      customer_name: 'Priya Sharma',
      order_id: 'HK-ORD-1024',
      order_total: '₹1,499',
      tracking_url: 'https://hopkid.in/orders/HK-ORD-1024',
      discount_code: 'HOPKID15',
      campaign_name: 'Summer Kids Collection',
      store_name: 'Hopkid',
    };
    return defaults[key] || match;
  });
};

const listTemplates = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {};
  if (query.category) where.category = query.category;
  if (query.channel) where.channel = query.channel;
  if (query.isActive !== undefined && query.isActive !== '') {
    where.isActive = query.isActive === 'true' || query.isActive === true;
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { subject: { contains: q, mode: 'insensitive' } },
      { title: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.notificationTemplate.findMany({
      where,
      skip,
      take: limit,
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.notificationTemplate.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getTemplateById = async (id) => {
  const tpl = await prisma.notificationTemplate.findUnique({ where: { id } });
  if (!tpl) throw new AppError('Notification template not found', 404);
  return tpl;
};

const extractVariables = (...texts) => {
  const found = new Set();
  for (const t of texts) {
    if (!t) continue;
    const matches = String(t).matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g);
    for (const m of matches) {
      if (!ALLOWED_VARIABLES.includes(m[1])) {
        throw new AppError(`Unsupported template variable "{{${m[1]}}}". Allowed: ${ALLOWED_VARIABLES.join(', ')}`, 400);
      }
      found.add(m[1]);
    }
  }
  return Array.from(found);
};

const createTemplate = async (payload, userId) => {
  const variables = extractVariables(payload.subject, payload.title, payload.body);
  const created = await prisma.notificationTemplate.create({
    data: {
      name: payload.name,
      category: payload.category || 'PROMOTIONAL',
      channel: payload.channel || 'EMAIL',
      subject: payload.subject || null,
      title: payload.title || null,
      body: payload.body,
      variables,
      isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
      createdById: userId || null,
    },
  });

  await auditLogService.record({
    actorId: userId,
    action: 'CREATE',
    module: 'Marketing',
    description: `Created notification template "${created.name}" (${created.channel})`,
    targetEntity: 'NotificationTemplate',
    targetId: created.id,
  });

  return created;
};

const updateTemplate = async (id, payload, userId) => {
  const existing = await getTemplateById(id);
  const variables = extractVariables(
    payload.subject !== undefined ? payload.subject : existing.subject,
    payload.title !== undefined ? payload.title : existing.title,
    payload.body !== undefined ? payload.body : existing.body
  );

  const updated = await prisma.notificationTemplate.update({
    where: { id },
    data: {
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(payload.category !== undefined ? { category: payload.category } : {}),
      ...(payload.channel !== undefined ? { channel: payload.channel } : {}),
      ...(payload.subject !== undefined ? { subject: payload.subject || null } : {}),
      ...(payload.title !== undefined ? { title: payload.title || null } : {}),
      ...(payload.body !== undefined ? { body: payload.body } : {}),
      ...(payload.isActive !== undefined ? { isActive: Boolean(payload.isActive) } : {}),
      variables,
    },
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Updated notification template "${updated.name}"`,
    targetEntity: 'NotificationTemplate',
    targetId: id,
  });

  return updated;
};

const deleteTemplate = async (id, userId) => {
  const existing = await getTemplateById(id);
  const activeRefs = await prisma.notificationChannel.count({
    where: {
      templateId: id,
      notificationCampaign: { status: { in: ['SCHEDULED', 'PROCESSING'] } },
    },
  });
  if (activeRefs > 0) {
    throw new AppError('Cannot delete a template referenced by scheduled or processing notifications', 400);
  }
  await prisma.notificationTemplate.delete({ where: { id } });

  await auditLogService.record({
    actorId: userId,
    action: 'DELETE',
    module: 'Marketing',
    description: `Deleted notification template "${existing.name}"`,
    targetEntity: 'NotificationTemplate',
    targetId: id,
  });
};

const previewTemplate = async (id, sampleData = {}) => {
  const tpl = await getTemplateById(id);
  return {
    id: tpl.id,
    channel: tpl.channel,
    subject: renderTemplateText(tpl.subject, sampleData),
    title: renderTemplateText(tpl.title, sampleData),
    body: renderTemplateText(tpl.body, sampleData),
    variables: tpl.variables,
  };
};

module.exports = {
  ALLOWED_VARIABLES,
  renderTemplateText,
  listTemplates,
  getTemplateById,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  previewTemplate,
};
