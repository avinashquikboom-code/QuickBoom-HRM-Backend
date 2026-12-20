const { prisma } = require('../../../common/config/database');

const CATEGORY_INCLUDE = {
  parent: { select: { id: true, name: true, slug: true } },
  _count: { select: { products: true, children: true } },
};

const listCategories = async ({ where, skip, limit, sortBy = 'displayOrder', sortOrder = 'asc' }) => {
  const safeSort = ['name', 'displayOrder', 'createdAt'].includes(sortBy) ? sortBy : 'displayOrder';
  const safeOrder = sortOrder === 'desc' ? 'desc' : 'asc';

  const [items, total] = await Promise.all([
    prisma.category.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ [safeSort]: safeOrder }, { name: 'asc' }],
      include: CATEGORY_INCLUDE,
    }),
    prisma.category.count({ where }),
  ]);
  return { items, total };
};

const getStats = async () => {
  const [totalCategories, activeCategories, inactiveCategories, totalSubcategories, categoriesWithoutProducts] =
    await Promise.all([
      prisma.category.count({ where: { deletedAt: null } }),
      prisma.category.count({ where: { deletedAt: null, isActive: true } }),
      prisma.category.count({ where: { deletedAt: null, isActive: false } }),
      prisma.category.count({ where: { deletedAt: null, parentId: { not: null } } }),
      prisma.category.count({ where: { deletedAt: null, products: { none: { deletedAt: null } } } }),
    ]);

  return {
    totalCategories,
    activeCategories,
    inactiveCategories,
    totalSubcategories,
    categoriesWithoutProducts,
  };
};

const findById = (id) =>
  prisma.category.findFirst({
    where: { id, deletedAt: null },
    include: {
      ...CATEGORY_INCLUDE,
      children: {
        where: { deletedAt: null },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        include: { _count: { select: { products: true } } },
      },
    },
  });

const findBySlug = (slug) => prisma.category.findUnique({ where: { slug } });
const create = (data) => prisma.category.create({ data, include: CATEGORY_INCLUDE });
const update = (id, data) => prisma.category.update({ where: { id }, data, include: CATEGORY_INCLUDE });

const listSubcategories = (parentId) =>
  prisma.category.findMany({
    where: { parentId, deletedAt: null },
    orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    include: CATEGORY_INCLUDE,
  });

const listProducts = async ({ categoryId, skip, limit }) => {
  const where = { categoryId, deletedAt: null };
  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: { id: true, name: true, slug: true, basePrice: true, mrp: true, status: true, images: true },
    }),
    prisma.product.count({ where }),
  ]);
  return { items, total };
};

module.exports = {
  listCategories,
  getStats,
  findById,
  findBySlug,
  create,
  update,
  listSubcategories,
  listProducts,
};
