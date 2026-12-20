const { prisma } = require('../../../common/config/database');

const listProducts = async ({ skip, limit, cursor, search, categoryId, brandId, status, minPrice, maxPrice, sortBy, sortOrder }) => {
  const where = {
    deletedAt: null,
    ...(status ? { status } : { status: 'ACTIVE' }),
    ...(categoryId ? { categoryId } : {}),
    ...(brandId ? { brandId } : {}),
    ...(minPrice !== undefined || maxPrice !== undefined
      ? {
          basePrice: {
            ...(minPrice !== undefined ? { gte: Number(minPrice) } : {}),
            ...(maxPrice !== undefined ? { lte: Number(maxPrice) } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { name: { contains: search, mode: 'insensitive' } },
            { description: { contains: search, mode: 'insensitive' } },
            { variants: { some: { sku: { contains: search, mode: 'insensitive' } } } },
          ],
        }
      : {}),
  };

  const allowedSort = new Set(['createdAt', 'basePrice', 'name', 'updatedAt']);
  const orderField = allowedSort.has(sortBy) ? sortBy : 'createdAt';

  const queryArgs = {
    where,
    take: limit,
    orderBy: [{ [orderField]: sortOrder }, { id: 'asc' }],
    include: {
      category: { select: { id: true, name: true, slug: true } },
      brand: { select: { id: true, name: true, slug: true } },
      variants: {
        where: { deletedAt: null },
        include: {
          inventory: { select: { warehouseId: true, quantityOnHand: true, quantityReserved: true } },
          barcodes: { where: { isActive: true }, select: { id: true, code: true, format: true } },
        },
      },
    },
  };

  if (cursor) {
    queryArgs.cursor = { id: cursor };
    queryArgs.skip = 1;
  } else {
    queryArgs.skip = skip;
  }

  const [items, total] = await Promise.all([
    prisma.product.findMany(queryArgs),
    prisma.product.count({ where }),
  ]);

  return { items, total };
};

const findProductByIdOrSlug = (idOrSlug) =>
  prisma.product.findFirst({
    where: {
      deletedAt: null,
      OR: [{ id: idOrSlug }, { slug: idOrSlug }],
    },
    include: {
      category: true,
      brand: true,
      variants: {
        where: { deletedAt: null },
        include: {
          inventory: { include: { warehouse: { select: { id: true, code: true, name: true } } } },
          barcodes: { where: { isActive: true } },
        },
      },
    },
  });

const createProductWithVariants = async (payload) => {
  const { variants, ...productData } = payload;
  return prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: productData,
    });

    for (const v of variants) {
      const { barcode, ...variantFields } = v;
      const variant = await tx.productVariant.create({
        data: {
          ...variantFields,
          productId: product.id,
        },
      });

      if (barcode) {
        await tx.barcode.create({
          data: {
            code: barcode,
            variantId: variant.id,
          },
        });
      }
    }

    return tx.product.findUnique({
      where: { id: product.id },
      include: { category: true, brand: true, variants: { include: { barcodes: true } } },
    });
  });
};

const updateProduct = (id, data) =>
  prisma.product.update({
    where: { id },
    data,
    include: { category: true, brand: true, variants: true },
  });

const softDeleteProduct = (id) =>
  prisma.product.update({
    where: { id },
    data: { deletedAt: new Date(), status: 'ARCHIVED' },
  });

module.exports = {
  listProducts,
  findProductByIdOrSlug,
  createProductWithVariants,
  updateProduct,
  softDeleteProduct,
};
