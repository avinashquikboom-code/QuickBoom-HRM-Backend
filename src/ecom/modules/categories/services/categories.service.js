const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const storageService = require('../../../common/services/storageService');
const repo = require('../repositories/categories.repository');

const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `cat-${Date.now()}`;

const assertNoCircularParent = async (categoryId, parentId) => {
  if (!parentId) return;
  if (categoryId && categoryId === parentId) {
    throw new AppError('A category cannot be its own parent', 400);
  }
  let currentId = parentId;
  const visited = new Set();
  while (currentId) {
    if (visited.has(currentId) || (categoryId && currentId === categoryId)) {
      throw new AppError('Circular parent category relationship detected', 400);
    }
    visited.add(currentId);
    const parent = await prisma.category.findUnique({
      where: { id: currentId },
      select: { id: true, parentId: true },
    });
    currentId = parent ? parent.parentId : null;
  }
};

const listCategories = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    deletedAt: null,
    ...(query.parentId === 'ROOT' ? { parentId: null } : query.parentId ? { parentId: query.parentId } : {}),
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

  const { items, total } = await repo.listCategories({
    where,
    skip,
    limit,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });

  return {
    items: items.map((c) => ({
      ...c,
      productCount: c._count?.products || 0,
      subcategoryCount: c._count?.children || 0,
    })),
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getStats = () => repo.getStats();

const getCategory = async (id) => {
  const cat = await repo.findById(id);
  if (!cat) throw new AppError('Category not found', 404);
  return {
    ...cat,
    productCount: cat._count?.products || 0,
    subcategoryCount: cat._count?.children || 0,
  };
};

const createCategory = async (payload, actorId) => {
  const slug = payload.slug ? slugify(payload.slug) : slugify(payload.name);
  const dup = await repo.findBySlug(slug);
  if (dup) throw new AppError(`Category slug "${slug}" already exists`, 409);

  const parentId = payload.parentId || null;
  if (parentId) {
    const parent = await repo.findById(parentId);
    if (!parent) throw new AppError('Parent category not found', 404);
  }

  const created = await repo.create({
    ...payload,
    slug,
    parentId,
  });

  await auditLogService.record({
    actorId,
    action: parentId ? 'SUBCATEGORY_CREATED' : 'CATEGORY_CREATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: created.id,
    description: `Created ${parentId ? 'subcategory' : 'category'} "${created.name}"`,
    afterData: created,
  });

  return created;
};

const updateCategory = async (id, payload, actorId) => {
  const before = await getCategory(id);
  const parentId = payload.parentId === '' ? null : payload.parentId;
  if (parentId !== undefined) {
    await assertNoCircularParent(id, parentId);
  }

  const data = { ...payload };
  if (parentId !== undefined) data.parentId = parentId;
  if (data.slug) {
    data.slug = slugify(data.slug);
    if (data.slug !== before.slug) {
      const dup = await repo.findBySlug(data.slug);
      if (dup) throw new AppError(`Category slug "${data.slug}" already exists`, 409);
    }
  }

  const updated = await repo.update(id, data);
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `Updated category "${updated.name}"`,
    beforeData: before,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const updateStatus = async (id, isActive, actorId) => {
  const before = await getCategory(id);
  const updated = await repo.update(id, { isActive });
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_STATUS_CHANGED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `${isActive ? 'Activated' : 'Deactivated'} category "${updated.name}"`,
    beforeData: { isActive: before.isActive },
    afterData: { isActive },
    useDiff: true,
  });
  return updated;
};

const updateOrder = async (id, displayOrder, actorId) => {
  await getCategory(id);
  const updated = await repo.update(id, { displayOrder });
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_ORDER_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `Updated display order for "${updated.name}" to ${displayOrder}`,
  });
  return updated;
};

const uploadImage = async (id, file, actorId) => {
  await getCategory(id);
  if (!file) throw new AppError('Image file is required', 400);
  if (file.size > 5 * 1024 * 1024) throw new AppError('Image must be 5MB or smaller', 400);

  const uploaded = await storageService.uploadFile(file, 'categories');
  const updated = await repo.update(id, { imageUrl: uploaded.url });
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_IMAGE_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `Uploaded image for category "${updated.name}"`,
  });
  return updated;
};

const removeImage = async (id, actorId) => {
  await getCategory(id);
  const updated = await repo.update(id, { imageUrl: null });
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_IMAGE_REMOVED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `Removed image for category "${updated.name}"`,
  });
  return updated;
};

const deleteCategory = async (id, actorId) => {
  const existing = await getCategory(id);
  const [productCount, childCount] = await Promise.all([
    prisma.product.count({ where: { categoryId: id, deletedAt: null } }),
    prisma.category.count({ where: { parentId: id, deletedAt: null } }),
  ]);

  if (productCount > 0) {
    throw new AppError(`Cannot delete category with ${productCount} active product(s). Reassign or archive products first.`, 400);
  }
  if (childCount > 0) {
    throw new AppError(`Cannot delete category with ${childCount} active subcategory(ies). Move or delete subcategories first.`, 400);
  }

  await repo.update(id, { deletedAt: new Date(), isActive: false });
  await auditLogService.record({
    actorId,
    action: 'CATEGORY_ARCHIVED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: id,
    description: `Archived/deleted category "${existing.name}"`,
  });
};

const listSubcategories = async (id) => {
  await getCategory(id);
  return repo.listSubcategories(id);
};

const createSubcategory = async (parentId, payload, actorId) =>
  createCategory({ ...payload, parentId }, actorId);

const listCategoryProducts = async (id, query) => {
  await getCategory(id);
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await repo.listProducts({ categoryId: id, skip, limit });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

module.exports = {
  listCategories,
  getStats,
  getCategory,
  createCategory,
  updateCategory,
  updateStatus,
  updateOrder,
  uploadImage,
  removeImage,
  deleteCategory,
  listSubcategories,
  createSubcategory,
  listCategoryProducts,
};
