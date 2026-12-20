const fs = require('fs');
const path = require('path');
const { prisma } = require('../../../../common/config/database');
const AppError = require('../../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');

const validateRedirect = (redirectType, url) => {
  if (!url) return;
  const trimmed = String(url).trim();
  if (redirectType === 'EXTERNAL') {
    if (!trimmed.startsWith('https://') && !trimmed.startsWith('http://')) {
      throw new AppError('External redirect URL must start with https:// or http://', 400);
    }
  } else if (
    trimmed &&
    !trimmed.startsWith('/') &&
    !trimmed.startsWith('https://') &&
    !trimmed.startsWith('http://')
  ) {
    throw new AppError('Redirect URL must start with /, https://, or http://', 400);
  }
};

const syncBannerStatuses = async () => {
  const now = new Date();
  await prisma.banner.updateMany({
    where: {
      status: 'SCHEDULED',
      autoPublish: true,
      startsAt: { lte: now },
      OR: [{ endsAt: null }, { endsAt: { gt: now } }],
    },
    data: { status: 'PUBLISHED', isActive: true },
  });
  await prisma.banner.updateMany({
    where: {
      status: { in: ['PUBLISHED', 'SCHEDULED'] },
      autoExpire: true,
      endsAt: { lte: now },
    },
    data: { status: 'EXPIRED', isActive: false },
  });
};

const getBannerStats = async () => {
  await syncBannerStatuses();
  const [total, active, draft, scheduled, expired, websitePublished, appPublished] = await Promise.all([
    prisma.banner.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.banner.count({ where: { status: 'PUBLISHED', isActive: true } }),
    prisma.banner.count({ where: { status: 'DRAFT' } }),
    prisma.banner.count({ where: { status: 'SCHEDULED' } }),
    prisma.banner.count({ where: { status: 'EXPIRED' } }),
    prisma.banner.count({ where: { status: 'PUBLISHED', isActive: true, websiteVisible: true } }),
    prisma.banner.count({ where: { status: 'PUBLISHED', isActive: true, appVisible: true } }),
  ]);

  return {
    totalBanners: total,
    activeBanners: active,
    draftBanners: draft,
    scheduledBanners: scheduled,
    expiredBanners: expired,
    websitePublished,
    appPublished,
  };
};

const listBanners = async (query = {}) => {
  await syncBannerStatuses();
  const { page, limit, skip } = parsePagination(query);
  const where = {};

  if (query.status && query.status !== 'ALL') {
    where.status = query.status;
  } else if (!query.includeArchived) {
    where.status = { not: 'ARCHIVED' };
  }
  if (query.placement) where.placement = query.placement;
  if (query.channel === 'WEBSITE') where.websiteVisible = true;
  if (query.channel === 'APP') where.appVisible = true;
  if (query.device === 'DESKTOP') where.desktopImageUrl = { not: null };
  if (query.device === 'MOBILE') where.mobileImageUrl = { not: null };
  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { title: { contains: q, mode: 'insensitive' } },
      { subtitle: { contains: q, mode: 'insensitive' } },
      { internalName: { contains: q, mode: 'insensitive' } },
    ];
  }

  const orderDir = query.sortOrder === 'asc' ? 'asc' : 'desc';
  const orderBy =
    query.sortBy === 'createdAt'
      ? { createdAt: orderDir }
      : [{ priority: orderDir }, { createdAt: 'desc' }];

  const [items, total] = await Promise.all([
    prisma.banner.findMany({ where, skip, take: limit, orderBy }),
    prisma.banner.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getBannerById = async (id) => {
  const banner = await prisma.banner.findUnique({ where: { id } });
  if (!banner) throw new AppError('Banner not found', 404);
  return banner;
};

const createBanner = async (payload, userId) => {
  const linkUrl = payload.redirectUrl || payload.linkUrl || null;
  validateRedirect(payload.redirectType || 'URL', linkUrl);
  if (payload.startsAt && payload.endsAt && new Date(payload.endsAt) < new Date(payload.startsAt)) {
    throw new AppError('End date must not precede start date', 400);
  }

  const primaryImage =
    payload.imageUrl || payload.desktopImageUrl || payload.mobileImageUrl || payload.tabletImageUrl || payload.thumbnailUrl;
  if (!primaryImage) {
    throw new AppError('At least one banner image (desktop or mobile) is required', 400);
  }

  const now = new Date();
  let status = payload.status || 'PUBLISHED';
  if (status === 'PUBLISHED' && payload.startsAt && new Date(payload.startsAt) > now) {
    status = 'SCHEDULED';
  }
  const isActive = status === 'PUBLISHED' && (payload.isActive !== undefined ? Boolean(payload.isActive) : true);

  const created = await prisma.banner.create({
    data: {
      title: payload.title,
      subtitle: payload.subtitle || null,
      description: payload.description || null,
      internalName: payload.internalName || null,
      imageUrl: primaryImage,
      desktopImageUrl: payload.desktopImageUrl || primaryImage,
      tabletImageUrl: payload.tabletImageUrl || null,
      mobileImageUrl: payload.mobileImageUrl || null,
      thumbnailUrl: payload.thumbnailUrl || null,
      ctaText: payload.ctaText || null,
      linkUrl,
      redirectType: payload.redirectType || 'URL',
      redirectReferenceId: payload.redirectReferenceId || null,
      placement: payload.placement || 'HOME_HERO',
      status,
      priority: Number(payload.priority || 0),
      startsAt: payload.startsAt ? new Date(payload.startsAt) : null,
      endsAt: payload.endsAt ? new Date(payload.endsAt) : null,
      timezone: payload.timezone || 'Asia/Kolkata',
      websiteVisible: payload.websiteVisible !== undefined ? Boolean(payload.websiteVisible) : true,
      appVisible: payload.appVisible !== undefined ? Boolean(payload.appVisible) : true,
      autoPublish: payload.autoPublish !== undefined ? Boolean(payload.autoPublish) : true,
      autoExpire: payload.autoExpire !== undefined ? Boolean(payload.autoExpire) : true,
      isActive,
      createdById: userId || null,
      updatedById: userId || null,
    },
  });

  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'CREATE',
      module: 'Banners',
      description: `Created banner "${created.title}" (${created.placement}, ${created.status})`,
      targetEntity: 'Banner',
      targetId: created.id,
    });
  }

  return created;
};

const updateBanner = async (id, payload, userId) => {
  const existing = await getBannerById(id);
  const linkUrl =
    payload.redirectUrl !== undefined
      ? payload.redirectUrl
      : payload.linkUrl !== undefined
        ? payload.linkUrl
        : existing.linkUrl;
  validateRedirect(payload.redirectType || existing.redirectType, linkUrl);

  const startsAt = payload.startsAt !== undefined ? (payload.startsAt ? new Date(payload.startsAt) : null) : existing.startsAt;
  const endsAt = payload.endsAt !== undefined ? (payload.endsAt ? new Date(payload.endsAt) : null) : existing.endsAt;
  if (startsAt && endsAt && endsAt < startsAt) {
    throw new AppError('End date must not precede start date', 400);
  }

  let status = payload.status || existing.status;
  if (payload.isActive !== undefined && !payload.status) {
    status = payload.isActive ? 'PUBLISHED' : 'DRAFT';
  }
  const isActive = status === 'PUBLISHED';

  const desktopImageUrl = payload.desktopImageUrl !== undefined ? payload.desktopImageUrl : existing.desktopImageUrl;
  const mobileImageUrl = payload.mobileImageUrl !== undefined ? payload.mobileImageUrl : existing.mobileImageUrl;
  const primaryImage = payload.imageUrl || desktopImageUrl || mobileImageUrl || existing.imageUrl;

  const updated = await prisma.banner.update({
    where: { id },
    data: {
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.subtitle !== undefined ? { subtitle: payload.subtitle || null } : {}),
      ...(payload.description !== undefined ? { description: payload.description || null } : {}),
      ...(payload.internalName !== undefined ? { internalName: payload.internalName || null } : {}),
      imageUrl: primaryImage,
      desktopImageUrl,
      ...(payload.tabletImageUrl !== undefined ? { tabletImageUrl: payload.tabletImageUrl || null } : {}),
      mobileImageUrl,
      ...(payload.thumbnailUrl !== undefined ? { thumbnailUrl: payload.thumbnailUrl || null } : {}),
      ...(payload.ctaText !== undefined ? { ctaText: payload.ctaText || null } : {}),
      linkUrl: linkUrl || null,
      ...(payload.redirectType !== undefined ? { redirectType: payload.redirectType } : {}),
      ...(payload.redirectReferenceId !== undefined ? { redirectReferenceId: payload.redirectReferenceId || null } : {}),
      ...(payload.placement !== undefined ? { placement: payload.placement } : {}),
      status,
      isActive,
      ...(payload.priority !== undefined ? { priority: Number(payload.priority) } : {}),
      startsAt,
      endsAt,
      ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
      ...(payload.websiteVisible !== undefined ? { websiteVisible: payload.websiteVisible } : {}),
      ...(payload.appVisible !== undefined ? { appVisible: payload.appVisible } : {}),
      ...(payload.autoPublish !== undefined ? { autoPublish: payload.autoPublish } : {}),
      ...(payload.autoExpire !== undefined ? { autoExpire: payload.autoExpire } : {}),
      updatedById: userId || null,
    },
  });

  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'UPDATE',
      module: 'Banners',
      description: `Updated banner "${updated.title}" (${updated.status})`,
      targetEntity: 'Banner',
      targetId: id,
    });
  }

  return updated;
};

const updateBannerStatus = async (id, payload, userId) => {
  const existing = await getBannerById(id);
  const nextStatus = payload.status || (payload.isActive ? 'PUBLISHED' : 'DRAFT');
  const nextActive = nextStatus === 'PUBLISHED';
  const updated = await prisma.banner.update({
    where: { id },
    data: { status: nextStatus, isActive: nextActive, updatedById: userId || null },
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Banners',
    description: `Changed banner "${updated.title}" status: ${existing.status} -> ${nextStatus}`,
    targetEntity: 'Banner',
    targetId: id,
  });

  return updated;
};

const reorderBanners = async (bannerIds, userId) => {
  await prisma.$transaction(
    bannerIds.map((id, idx) =>
      prisma.banner.update({
        where: { id },
        data: { priority: bannerIds.length - idx, updatedById: userId || null },
      })
    )
  );
  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'UPDATE',
      module: 'Banners',
      description: `Reordered ${bannerIds.length} banners`,
      targetEntity: 'Banner',
    });
  }
  return { reordered: bannerIds.length };
};

const duplicateBanner = async (id, userId) => {
  const existing = await getBannerById(id);
  return createBanner(
    {
      title: `${existing.title} (Copy)`,
      subtitle: existing.subtitle,
      description: existing.description,
      internalName: existing.internalName ? `${existing.internalName}_copy` : null,
      imageUrl: existing.imageUrl,
      desktopImageUrl: existing.desktopImageUrl,
      tabletImageUrl: existing.tabletImageUrl,
      mobileImageUrl: existing.mobileImageUrl,
      thumbnailUrl: existing.thumbnailUrl,
      ctaText: existing.ctaText,
      linkUrl: existing.linkUrl,
      redirectType: existing.redirectType,
      redirectReferenceId: existing.redirectReferenceId,
      placement: existing.placement,
      status: 'DRAFT',
      priority: existing.priority,
      startsAt: existing.startsAt ? existing.startsAt.toISOString() : null,
      endsAt: existing.endsAt ? existing.endsAt.toISOString() : null,
      timezone: existing.timezone,
      websiteVisible: existing.websiteVisible,
      appVisible: existing.appVisible,
      autoPublish: existing.autoPublish,
      autoExpire: existing.autoExpire,
      isActive: false,
    },
    userId
  );
};

const deleteBanner = async (id, userId) => {
  const existing = await getBannerById(id);
  await prisma.banner.delete({ where: { id } });
  await auditLogService.record({
    actorId: userId,
    action: 'DELETE',
    module: 'Banners',
    description: `Deleted banner "${existing.title}"`,
    targetEntity: 'Banner',
    targetId: id,
  });
};

const uploadBannerImage = async (file) => {
  if (!file) throw new AppError('Image file is required', 400);
  const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
  if (!allowed.has(file.mimetype)) {
    throw new AppError('Only JPG, JPEG, PNG, and WebP images are supported', 400);
  }
  const uploadDir = path.join(process.cwd(), 'uploads', 'banners');
  fs.mkdirSync(uploadDir, { recursive: true });
  const ext = path.extname(file.originalname || '') || '.png';
  const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
  fs.writeFileSync(path.join(uploadDir, safeName), file.buffer);
  const storageKey = `banners/${safeName}`;
  return {
    url: `/uploads/${storageKey}`,
    storageKey,
    fileName: file.originalname || safeName,
    mimeType: file.mimetype,
    fileSize: file.size,
  };
};

const listStorefrontBanners = async (query = {}) => {
  await syncBannerStatuses();
  const at = query.activeAt ? new Date(query.activeAt) : new Date();
  const where = {
    status: 'PUBLISHED',
    isActive: true,
    OR: [{ startsAt: null }, { startsAt: { lte: at } }],
    AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: at } }] }],
  };

  if (query.placement) where.placement = query.placement;
  if (query.channel === 'WEBSITE') where.websiteVisible = true;
  if (query.channel === 'APP') where.appVisible = true;

  const banners = await prisma.banner.findMany({
    where,
    orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }],
    select: {
      id: true,
      title: true,
      subtitle: true,
      description: true,
      imageUrl: true,
      desktopImageUrl: true,
      tabletImageUrl: true,
      mobileImageUrl: true,
      thumbnailUrl: true,
      ctaText: true,
      linkUrl: true,
      redirectType: true,
      redirectReferenceId: true,
      placement: true,
      priority: true,
      websiteVisible: true,
      appVisible: true,
      startsAt: true,
      endsAt: true,
    },
  });

  const device = String(query.device || 'DESKTOP').toUpperCase();
  return banners.map((b) => {
    const resolvedImageUrl =
      device === 'MOBILE'
        ? b.mobileImageUrl || b.desktopImageUrl || b.imageUrl
        : device === 'TABLET'
          ? b.tabletImageUrl || b.desktopImageUrl || b.imageUrl
          : b.desktopImageUrl || b.imageUrl;
    return { ...b, resolvedImageUrl };
  });
};

module.exports = {
  syncBannerStatuses,
  getBannerStats,
  listBanners,
  getBannerById,
  createBanner,
  updateBanner,
  updateBannerStatus,
  reorderBanners,
  duplicateBanner,
  deleteBanner,
  uploadBannerImage,
  listStorefrontBanners,
};
