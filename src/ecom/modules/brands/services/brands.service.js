const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const storageService = require('../../../common/services/storageService');
const repo = require('../repositories/brands.repository');

const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `brand-${Date.now()}`;

const listBrands = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    deletedAt: null,
    ...(query.isActive !== undefined && query.isActive !== ''
      ? { isActive: query.isActive === 'true' || query.isActive === true }
      : {}),
    ...(query.hasProducts === 'true'
      ? { products: { some: { deletedAt: null } } }
      : query.hasProducts === 'false'
        ? { products: { none: { deletedAt: null } } }
        : {}),
    ...(query.search
      ? {
          OR: [
            { name: { contains: String(query.search), mode: 'insensitive' } },
            { slug: { contains: String(query.search), mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const { items, total } = await repo.listBrands({
    where,
    skip,
    limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });

  return {
    items: items.map((b) => ({
      ...b,
      productCount: b._count?.products || 0,
    })),
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getStats = () => repo.getStats();

const getBrand = async (id) => {
  const brand = await repo.findById(id);
  if (!brand) throw new AppError('Brand not found', 404);
  return {
    ...brand,
    productCount: brand._count?.products || 0,
  };
};

const createBrand = async (payload, actorId) => {
  const slug = payload.slug ? slugify(payload.slug) : slugify(payload.name);
  const dup = await repo.findByNameOrSlug(payload.name.trim(), slug);
  if (dup) throw new AppError('A brand with this name or slug already exists', 409);

  const created = await repo.create({
    ...payload,
    name: payload.name.trim(),
    slug,
  });

  await auditLogService.record({
    actorId,
    action: 'BRAND_CREATED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: created.id,
    description: `Created brand "${created.name}"`,
    afterData: created,
  });

  return created;
};

const updateBrand = async (id, payload, actorId) => {
  const before = await getBrand(id);
  const data = { ...payload };
  if (data.slug) data.slug = slugify(data.slug);

  const updated = await repo.update(id, data);
  await auditLogService.record({
    actorId,
    action: 'BRAND_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `Updated brand "${updated.name}"`,
    beforeData: before,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const updateStatus = async (id, isActive, actorId) => {
  const before = await getBrand(id);
  const updated = await repo.update(id, { isActive });
  await auditLogService.record({
    actorId,
    action: 'BRAND_STATUS_CHANGED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `${isActive ? 'Activated' : 'Deactivated'} brand "${updated.name}"`,
    beforeData: { isActive: before.isActive },
    afterData: { isActive },
    useDiff: true,
  });
  return updated;
};

const updateOrder = async (id, displayOrder, actorId) => {
  await getBrand(id);
  const updated = await repo.update(id, { displayOrder });
  await auditLogService.record({
    actorId,
    action: 'BRAND_ORDER_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `Updated display order for brand "${updated.name}" to ${displayOrder}`,
  });
  return updated;
};

const uploadLogo = async (id, file, actorId) => {
  await getBrand(id);
  if (!file) throw new AppError('Logo image is required', 400);
  if (file.size > 5 * 1024 * 1024) throw new AppError('Logo must be 5MB or smaller', 400);

  const uploaded = await storageService.uploadFile(file, 'brands');
  const updated = await repo.update(id, { logoUrl: uploaded.url });
  await auditLogService.record({
    actorId,
    action: 'BRAND_LOGO_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `Uploaded logo for brand "${updated.name}"`,
  });
  return updated;
};

const removeLogo = async (id, actorId) => {
  await getBrand(id);
  const updated = await repo.update(id, { logoUrl: null });
  await auditLogService.record({
    actorId,
    action: 'BRAND_LOGO_REMOVED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `Removed logo for brand "${updated.name}"`,
  });
  return updated;
};

const deleteBrand = async (id, actorId) => {
  const existing = await getBrand(id);
  const productCount = await prisma.product.count({ where: { brandId: id, deletedAt: null } });
  if (productCount > 0) {
    throw new AppError(`Cannot delete brand with ${productCount} active product(s). Reassign or archive products first.`, 400);
  }

  await repo.update(id, { deletedAt: new Date(), isActive: false });
  await auditLogService.record({
    actorId,
    action: 'BRAND_ARCHIVED',
    module: 'Categories & Brands',
    entityType: 'Brand',
    entityId: id,
    description: `Archived/deleted brand "${existing.name}"`,
  });
};

const listBrandProducts = async (id, query) => {
  await getBrand(id);
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await repo.listProducts({ brandId: id, skip, limit });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

module.exports = {
  listBrands,
  getStats,
  getBrand,
  createBrand,
  updateBrand,
  updateStatus,
  updateOrder,
  uploadLogo,
  removeLogo,
  deleteBrand,
  listBrandProducts,
};
