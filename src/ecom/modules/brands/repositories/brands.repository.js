const { prisma } = require('../../../common/config/database');

const BRAND_INCLUDE = {
  _count: { select: { products: true } },
};

const listBrands = async ({ where, skip, limit, sortBy = 'displayOrder', sortOrder = 'asc' }) => {
  const safeSort = ['name', 'displayOrder', 'createdAt'].includes(sortBy) ? sortBy : 'displayOrder';
  const safeOrder = sortOrder === 'desc' ? 'desc' : 'asc';

  const [items, total] = await Promise.all([
    prisma.brand.findMany({
      where,
      skip,
      take: limit,
      orderBy: [{ [safeSort]: safeOrder }, { name: 'asc' }],
      include: BRAND_INCLUDE,
    }),
    prisma.brand.count({ where }),
  ]);
  return { items, total };
};

const getStats = async () => {
  const [totalBrands, activeBrands, inactiveBrands, brandsWithProducts, brandsWithoutProducts] =
    await Promise.all([
      prisma.brand.count({ where: { deletedAt: null } }),
      prisma.brand.count({ where: { deletedAt: null, isActive: true } }),
      prisma.brand.count({ where: { deletedAt: null, isActive: false } }),
      prisma.brand.count({ where: { deletedAt: null, products: { some: { deletedAt: null } } } }),
      prisma.brand.count({ where: { deletedAt: null, products: { none: { deletedAt: null } } } }),
    ]);

  return {
    totalBrands,
    activeBrands,
    inactiveBrands,
    brandsWithProducts,
    brandsWithoutProducts,
  };
};

const findById = (id) =>
  prisma.brand.findFirst({
    where: { id, deletedAt: null },
    include: BRAND_INCLUDE,
  });

const findByNameOrSlug = (name, slug) =>
  prisma.brand.findFirst({
    where: { OR: [{ name }, { slug }] },
  });

const create = (data) => prisma.brand.create({ data, include: BRAND_INCLUDE });
const update = (id, data) => prisma.brand.update({ where: { id }, data, include: BRAND_INCLUDE });

const listProducts = async ({ brandId, skip, limit }) => {
  const where = { brandId, deletedAt: null };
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
  listBrands,
  getStats,
  findById,
  findByNameOrSlug,
  create,
  update,
  listProducts,
};
