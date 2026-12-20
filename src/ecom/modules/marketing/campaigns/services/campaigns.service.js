const fs = require('fs');
const path = require('path');
const { prisma } = require('../../../../common/config/database');
const AppError = require('../../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');

const generateCampaignCode = () => `CMP-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

const CAMPAIGN_INCLUDE = {
  assets: { orderBy: { displayOrder: 'asc' } },
  audiences: true,
  platforms: true,
};

const validateDestination = (payload) => {
  if (payload.destinationType === 'WEBSITE_URL' && payload.destinationUrl) {
    const url = String(payload.destinationUrl).trim();
    if (!url.startsWith('https://') && !url.startsWith('http://') && !url.startsWith('/')) {
      throw new AppError('Destination URL must start with https://, http://, or /', 400);
    }
  }
  if (payload.startAt && payload.endAt) {
    if (new Date(payload.endAt) < new Date(payload.startAt)) {
      throw new AppError('End date must not precede start date', 400);
    }
  }
};

const syncScheduledAndExpiredCampaigns = async () => {
  const now = new Date();
  await prisma.marketingCampaign.updateMany({
    where: {
      status: 'SCHEDULED',
      startAt: { lte: now },
      OR: [{ endAt: null }, { endAt: { gt: now } }],
    },
    data: { status: 'ACTIVE' },
  });
  await prisma.marketingCampaign.updateMany({
    where: {
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      endAt: { lte: now },
    },
    data: { status: 'EXPIRED' },
  });
};

const getStats = async () => {
  await syncScheduledAndExpiredCampaigns();
  const [total, active, draft, scheduled, paused, expired, archived] = await Promise.all([
    prisma.marketingCampaign.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.marketingCampaign.count({ where: { status: 'ACTIVE' } }),
    prisma.marketingCampaign.count({ where: { status: 'DRAFT' } }),
    prisma.marketingCampaign.count({ where: { status: 'SCHEDULED' } }),
    prisma.marketingCampaign.count({ where: { status: 'PAUSED' } }),
    prisma.marketingCampaign.count({ where: { status: 'EXPIRED' } }),
    prisma.marketingCampaign.count({ where: { status: 'ARCHIVED' } }),
  ]);

  return {
    totalCampaigns: total,
    activeCampaigns: active,
    draftCampaigns: draft,
    scheduledCampaigns: scheduled,
    pausedCampaigns: paused,
    expiredCampaigns: expired,
    archivedCampaigns: archived,
  };
};

const listCampaigns = async (query = {}) => {
  await syncScheduledAndExpiredCampaigns();
  const { page, limit, skip } = parsePagination(query);
  const where = {};
  if (query.status && query.status !== 'ALL') {
    where.status = query.status;
  } else if (!query.includeArchived) {
    where.status = { not: 'ARCHIVED' };
  }
  if (query.campaignType) where.campaignType = query.campaignType;
  if (query.platform) {
    where.platforms = {
      some: { platform: { in: [query.platform, 'BOTH'] } },
    };
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { campaignCode: { contains: q, mode: 'insensitive' } },
      { description: { contains: q, mode: 'insensitive' } },
    ];
  }

  const orderDir = query.sortOrder === 'asc' ? 'asc' : 'desc';
  const orderBy =
    query.sortBy === 'priority'
      ? [{ priority: orderDir }, { displayOrder: 'asc' }]
      : query.sortBy === 'startAt'
        ? { startAt: orderDir }
        : { createdAt: orderDir };

  const [items, total] = await Promise.all([
    prisma.marketingCampaign.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: CAMPAIGN_INCLUDE,
    }),
    prisma.marketingCampaign.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCampaignById = async (id) => {
  const campaign = await prisma.marketingCampaign.findUnique({
    where: { id },
    include: CAMPAIGN_INCLUDE,
  });
  if (!campaign) throw new AppError('Campaign not found', 404);
  return campaign;
};

const createCampaign = async (payload, userId) => {
  validateDestination(payload);
  const campaignCode = payload.campaignCode?.trim() || generateCampaignCode();
  const existingCode = await prisma.marketingCampaign.findUnique({ where: { campaignCode } });
  if (existingCode) throw new AppError(`Campaign code "${campaignCode}" already exists`, 409);

  let status = payload.status || 'DRAFT';
  const now = new Date();
  if (status === 'ACTIVE' && payload.startAt && new Date(payload.startAt) > now) {
    status = 'SCHEDULED';
  }

  const created = await prisma.marketingCampaign.create({
    data: {
      name: payload.name,
      description: payload.description || null,
      campaignCode,
      campaignType: payload.campaignType || 'PROMOTIONAL',
      destinationType: payload.destinationType || 'WEBSITE_URL',
      destinationUrl: payload.destinationUrl || null,
      internalRoute: payload.internalRoute || null,
      targetProductId: payload.targetProductId || null,
      targetCategoryId: payload.targetCategoryId || null,
      targetCollection: payload.targetCollection || null,
      startAt: payload.startAt ? new Date(payload.startAt) : null,
      endAt: payload.endAt ? new Date(payload.endAt) : null,
      timezone: payload.timezone || 'Asia/Kolkata',
      priority: Number(payload.priority || 0),
      displayOrder: Number(payload.displayOrder || 0),
      isFeatured: Boolean(payload.isFeatured),
      status,
      createdById: userId || null,
      platforms: {
        create: (payload.platforms || ['BOTH']).map((p) => ({ platform: p })),
      },
      audiences: {
        create: [{ audienceType: payload.audienceType || 'ALL_CUSTOMERS', conditions: payload.audienceConditions || {} }],
      },
      assets: {
        create: (payload.assets || []).map((a, idx) => ({
          platform: a.platform || 'BOTH',
          deviceType: a.deviceType || 'DESKTOP',
          imageUrl: a.imageUrl,
          storageKey: a.storageKey || null,
          fileName: a.fileName || null,
          mimeType: a.mimeType || null,
          fileSize: a.fileSize ?? null,
          displayOrder: a.displayOrder ?? idx,
        })),
      },
    },
    include: CAMPAIGN_INCLUDE,
  });

  await auditLogService.record({
    actorId: userId,
    action: 'CREATE',
    module: 'Marketing',
    description: `Created marketing campaign "${created.name}" (${created.campaignCode})`,
    targetEntity: 'MarketingCampaign',
    targetId: created.id,
    newValues: { status: created.status, campaignType: created.campaignType },
  });

  return created;
};

const updateCampaign = async (id, payload, userId) => {
  const existing = await getCampaignById(id);
  validateDestination(payload);

  const updated = await prisma.$transaction(async (tx) => {
    if (payload.platforms) {
      await tx.campaignPlatform.deleteMany({ where: { campaignId: id } });
    }
    if (payload.audienceType || payload.audienceConditions) {
      await tx.campaignAudience.deleteMany({ where: { campaignId: id } });
    }
    if (payload.assets) {
      await tx.campaignAsset.deleteMany({ where: { campaignId: id } });
    }

    return tx.marketingCampaign.update({
      where: { id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.description !== undefined ? { description: payload.description || null } : {}),
        ...(payload.campaignType !== undefined ? { campaignType: payload.campaignType } : {}),
        ...(payload.destinationType !== undefined ? { destinationType: payload.destinationType } : {}),
        ...(payload.destinationUrl !== undefined ? { destinationUrl: payload.destinationUrl || null } : {}),
        ...(payload.internalRoute !== undefined ? { internalRoute: payload.internalRoute || null } : {}),
        ...(payload.targetProductId !== undefined ? { targetProductId: payload.targetProductId || null } : {}),
        ...(payload.targetCategoryId !== undefined ? { targetCategoryId: payload.targetCategoryId || null } : {}),
        ...(payload.targetCollection !== undefined ? { targetCollection: payload.targetCollection || null } : {}),
        ...(payload.startAt !== undefined ? { startAt: payload.startAt ? new Date(payload.startAt) : null } : {}),
        ...(payload.endAt !== undefined ? { endAt: payload.endAt ? new Date(payload.endAt) : null } : {}),
        ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
        ...(payload.priority !== undefined ? { priority: Number(payload.priority) } : {}),
        ...(payload.displayOrder !== undefined ? { displayOrder: Number(payload.displayOrder) } : {}),
        ...(payload.isFeatured !== undefined ? { isFeatured: Boolean(payload.isFeatured) } : {}),
        ...(payload.status !== undefined ? { status: payload.status } : {}),
        ...(payload.platforms
          ? { platforms: { create: payload.platforms.map((p) => ({ platform: p })) } }
          : {}),
        ...(payload.audienceType || payload.audienceConditions
          ? {
              audiences: {
                create: [
                  {
                    audienceType: payload.audienceType || existing.audiences?.[0]?.audienceType || 'ALL_CUSTOMERS',
                    conditions: payload.audienceConditions || {},
                  },
                ],
              },
            }
          : {}),
        ...(payload.assets
          ? {
              assets: {
                create: payload.assets.map((a, idx) => ({
                  platform: a.platform || 'BOTH',
                  deviceType: a.deviceType || 'DESKTOP',
                  imageUrl: a.imageUrl,
                  storageKey: a.storageKey || null,
                  fileName: a.fileName || null,
                  mimeType: a.mimeType || null,
                  fileSize: a.fileSize ?? null,
                  displayOrder: a.displayOrder ?? idx,
                })),
              },
            }
          : {}),
      },
      include: CAMPAIGN_INCLUDE,
    });
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Updated marketing campaign "${updated.name}"`,
    targetEntity: 'MarketingCampaign',
    targetId: id,
  });

  return updated;
};

const publishCampaign = async (id, userId) => {
  const existing = await getCampaignById(id);
  const now = new Date();
  if (existing.endAt && new Date(existing.endAt) <= now) {
    throw new AppError('Cannot publish an expired campaign. Update the end date first.', 400);
  }
  const nextStatus = existing.startAt && new Date(existing.startAt) > now ? 'SCHEDULED' : 'ACTIVE';
  const updated = await prisma.marketingCampaign.update({
    where: { id },
    data: { status: nextStatus },
    include: CAMPAIGN_INCLUDE,
  });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Published campaign "${updated.name}" (${nextStatus})`,
    targetEntity: 'MarketingCampaign',
    targetId: id,
    newValues: { status: nextStatus },
  });
  return updated;
};

const pauseCampaign = async (id, userId) => {
  const existing = await getCampaignById(id);
  if (existing.status === 'ARCHIVED') throw new AppError('Cannot pause an archived campaign', 400);
  const updated = await prisma.marketingCampaign.update({
    where: { id },
    data: { status: 'PAUSED' },
    include: CAMPAIGN_INCLUDE,
  });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Paused campaign "${updated.name}"`,
    targetEntity: 'MarketingCampaign',
    targetId: id,
    newValues: { status: 'PAUSED' },
  });
  return updated;
};

const archiveCampaign = async (id, userId) => {
  await getCampaignById(id);
  const updated = await prisma.marketingCampaign.update({
    where: { id },
    data: { status: 'ARCHIVED' },
    include: CAMPAIGN_INCLUDE,
  });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Archived campaign "${updated.name}"`,
    targetEntity: 'MarketingCampaign',
    targetId: id,
    newValues: { status: 'ARCHIVED' },
  });
  return updated;
};

const deleteDraftCampaign = async (id, userId) => {
  const existing = await getCampaignById(id);
  if (existing.status !== 'DRAFT') {
    throw new AppError('Only DRAFT campaigns can be permanently deleted; archive active/past campaigns instead.', 400);
  }
  await prisma.marketingCampaign.delete({ where: { id } });
  await auditLogService.record({
    actorId: userId,
    action: 'DELETE',
    module: 'Marketing',
    description: `Deleted draft campaign "${existing.name}"`,
    targetEntity: 'MarketingCampaign',
    targetId: id,
  });
};

const duplicateCampaign = async (id, userId) => {
  const existing = await getCampaignById(id);
  return createCampaign(
    {
      name: `${existing.name} (Copy)`,
      description: existing.description,
      campaignCode: generateCampaignCode(),
      campaignType: existing.campaignType,
      destinationType: existing.destinationType,
      destinationUrl: existing.destinationUrl,
      internalRoute: existing.internalRoute,
      targetProductId: existing.targetProductId,
      targetCategoryId: existing.targetCategoryId,
      targetCollection: existing.targetCollection,
      startAt: existing.startAt ? existing.startAt.toISOString() : null,
      endAt: existing.endAt ? existing.endAt.toISOString() : null,
      timezone: existing.timezone,
      priority: existing.priority,
      displayOrder: existing.displayOrder,
      isFeatured: false,
      status: 'DRAFT',
      platforms: existing.platforms.map((p) => p.platform),
      audienceType: existing.audiences?.[0]?.audienceType || 'ALL_CUSTOMERS',
      audienceConditions: existing.audiences?.[0]?.conditions || {},
      assets: existing.assets.map((a) => ({
        platform: a.platform,
        deviceType: a.deviceType,
        imageUrl: a.imageUrl,
        storageKey: a.storageKey,
        fileName: a.fileName,
        mimeType: a.mimeType,
        fileSize: a.fileSize,
        displayOrder: a.displayOrder,
      })),
    },
    userId
  );
};

const uploadCampaignMedia = async (file) => {
  if (!file) throw new AppError('Image file is required', 400);
  const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (!allowed.has(file.mimetype)) {
    throw new AppError('Only JPG, JPEG, PNG, and WebP images are supported', 400);
  }
  const uploadDir = path.join(process.cwd(), 'uploads', 'campaigns');
  fs.mkdirSync(uploadDir, { recursive: true });
  const ext = path.extname(file.originalname || '') || '.png';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  const filePath = path.join(uploadDir, safeName);
  fs.writeFileSync(filePath, file.buffer);
  const storageKey = `campaigns/${safeName}`;
  return {
    imageUrl: `/uploads/${storageKey}`,
    storageKey,
    fileName: file.originalname || safeName,
    mimeType: file.mimetype,
    fileSize: file.size,
  };
};

const listActivePublicCampaigns = async (query = {}) => {
  await syncScheduledAndExpiredCampaigns();
  const now = new Date();
  const where = {
    status: 'ACTIVE',
    OR: [{ startAt: null }, { startAt: { lte: now } }],
    AND: [{ OR: [{ endAt: null }, { endAt: { gt: now } }] }],
  };

  if (query.platform) {
    where.platforms = {
      some: { platform: { in: [query.platform, 'BOTH'] } },
    };
  }

  const campaigns = await prisma.marketingCampaign.findMany({
    where,
    orderBy: [{ priority: 'desc' }, { displayOrder: 'asc' }, { createdAt: 'desc' }],
    include: CAMPAIGN_INCLUDE,
  });

  if (query.deviceType) {
    return campaigns.map((c) => ({
      ...c,
      assets: c.assets.filter((a) => a.deviceType === query.deviceType || a.platform === 'BOTH'),
    }));
  }

  return campaigns;
};

module.exports = {
  syncScheduledAndExpiredCampaigns,
  getStats,
  listCampaigns,
  getCampaignById,
  createCampaign,
  updateCampaign,
  publishCampaign,
  pauseCampaign,
  archiveCampaign,
  deleteDraftCampaign,
  duplicateCampaign,
  uploadCampaignMedia,
  listActivePublicCampaigns,
};
