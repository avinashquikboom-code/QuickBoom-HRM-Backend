const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const { getOrSetCatalogCache, getCatalogVersion } = require('../../../common/cache/catalogCache');
const marketingModule = require('../../marketing');
const offersModule = require('../../offers');

const CACHE_TTL_MS = 30 * 1000;

const channelVisibilityWhere = (channel = 'ECOM_WEB') =>
  channel === 'ECOM_APP' ? { appVisible: true } : { websiteVisible: true };

const channelEntityVisibilityWhere = (channel = 'ECOM_WEB') =>
  channel === 'ECOM_APP' ? { showOnCustomerApp: true } : { showOnWebsite: true };

const buildProductSummary = (p) => {
  const activeVariants = (p.variants || []).filter((v) => v.isActive && !v.deletedAt);
  const stockCount = activeVariants.reduce(
    (sum, v) =>
      sum +
      (v.inventory || []).reduce((s, inv) => s + Math.max((inv.quantityOnHand || 0) - (inv.quantityReserved || 0), 0), 0),
    0
  );
  const orderedImages = (p.productImages || []).length > 0
    ? p.productImages.map((img) => img.url)
    : Array.isArray(p.images)
      ? p.images
      : [];

  return {
    id: p.id,
    name: p.name,
    slug: p.slug,
    skuPrefix: p.skuPrefix,
    shortDescription: p.shortDescription,
    description: p.description,
    basePrice: Number(p.basePrice),
    mrp: Number(p.mrp),
    discount: Number(p.discount || 0),
    discountType: p.discountType,
    taxRate: Number(p.taxRate || 0),
    images: orderedImages,
    productImages: p.productImages || [],
    tags: p.tags || [],
    isFeatured: Boolean(p.isFeatured),
    isBestSeller: Boolean(p.isBestSeller),
    isNewArrival: Boolean(p.isNewArrival),
    averageRating: Number(p.averageRating || 0),
    approvedReviewCount: p.approvedReviewCount || 0,
    seoTitle: p.seoTitle,
    seoDescription: p.seoDescription,
    seoKeywords: p.seoKeywords || [],
    categoryId: p.categoryId,
    category: p.category
      ? { id: p.category.id, name: p.category.name, slug: p.category.slug }
      : null,
    brandId: p.brandId,
    brand: p.brand
      ? { id: p.brand.id, name: p.brand.name, slug: p.brand.slug, logoUrl: p.brand.logoUrl }
      : null,
    variants: activeVariants.map((v) => ({
      id: v.id,
      sku: v.sku,
      title: v.title,
      size: v.size,
      color: v.color,
      ageGroup: v.ageGroup,
      mrp: Number(v.mrp),
      sellingPrice: Number(v.sellingPrice),
      stockQty: (v.inventory || []).reduce(
        (s, inv) => s + Math.max((inv.quantityOnHand || 0) - (inv.quantityReserved || 0), 0),
        0
      ),
    })),
    stockCount,
    inStock: !p.trackInventory || p.allowBackorders || stockCount > 0,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
};

const productInclude = {
  category: { select: { id: true, name: true, slug: true, isActive: true, deletedAt: true } },
  brand: { select: { id: true, name: true, slug: true, logoUrl: true, isActive: true, deletedAt: true } },
  productImages: { orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }] },
  variants: {
    where: { isActive: true, deletedAt: null },
    include: { inventory: { select: { quantityOnHand: true, quantityReserved: true } } },
  },
};

const listStorefrontCategories = async (query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const cacheKey = `categories:${channel}:${JSON.stringify(query)}`;
  return getOrSetCatalogCache(cacheKey, CACHE_TTL_MS, async () => {
    const where = {
      isActive: true,
      deletedAt: null,
      ...channelEntityVisibilityWhere(channel),
      ...(query.featured === 'true' ? { isFeatured: true } : {}),
      ...(query.parentId !== undefined ? { parentId: query.parentId || null } : {}),
    };

    const categories = await prisma.category.findMany({
      where,
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        children: {
          where: { isActive: true, deletedAt: null, ...channelEntityVisibilityWhere(channel) },
          orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
        },
        _count: {
          select: {
            products: {
              where: { status: 'ACTIVE', deletedAt: null, ...channelVisibilityWhere(channel) },
            },
          },
        },
      },
    });

    return categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      description: c.description,
      imageUrl: c.imageUrl,
      bannerUrl: c.bannerUrl,
      displayOrder: c.displayOrder,
      parentId: c.parentId,
      isFeatured: c.isFeatured,
      seoTitle: c.seoTitle,
      seoDescription: c.seoDescription,
      productCount: c._count?.products || 0,
      children: (c.children || []).map((ch) => ({
        id: ch.id,
        name: ch.name,
        slug: ch.slug,
        description: ch.description,
        imageUrl: ch.imageUrl,
        bannerUrl: ch.bannerUrl,
        displayOrder: ch.displayOrder,
        parentId: ch.parentId,
        isFeatured: ch.isFeatured,
      })),
    }));
  });
};

const listStorefrontBrands = async (query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const cacheKey = `brands:${channel}:${JSON.stringify(query)}`;
  return getOrSetCatalogCache(cacheKey, CACHE_TTL_MS, async () => {
    const where = {
      isActive: true,
      deletedAt: null,
      ...channelEntityVisibilityWhere(channel),
      ...(query.featured === 'true' ? { isFeatured: true } : {}),
      ...(query.search
        ? { name: { contains: String(query.search).trim(), mode: 'insensitive' } }
        : {}),
    };

    const brands = await prisma.brand.findMany({
      where,
      orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      include: {
        _count: {
          select: {
            products: {
              where: { status: 'ACTIVE', deletedAt: null, ...channelVisibilityWhere(channel) },
            },
          },
        },
      },
    });

    return brands.map((b) => ({
      id: b.id,
      name: b.name,
      slug: b.slug,
      logoUrl: b.logoUrl,
      bannerUrl: b.bannerUrl,
      description: b.description,
      websiteUrl: b.websiteUrl,
      displayOrder: b.displayOrder,
      isFeatured: b.isFeatured,
      seoTitle: b.seoTitle,
      seoDescription: b.seoDescription,
      productCount: b._count?.products || 0,
    }));
  });
};

const listStorefrontProducts = async (query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const { page, limit, skip } = parsePagination(query);
  const cacheKey = `products:${channel}:${JSON.stringify({ ...query, page, limit })}`;

  return getOrSetCatalogCache(cacheKey, CACHE_TTL_MS, async () => {
    let categoryIds = null;
    if (query.categoryId) {
      const cat = await prisma.category.findFirst({
        where: {
          OR: [{ id: String(query.categoryId) }, { slug: String(query.categoryId) }],
          isActive: true,
          deletedAt: null,
        },
        include: {
          children: {
            where: { isActive: true, deletedAt: null },
            select: { id: true },
          },
        },
      });
      if (!cat) {
        return { items: [], meta: buildPaginationMeta({ total: 0, page, limit }) };
      }
      categoryIds = [cat.id, ...(cat.children || []).map((c) => c.id)];
    }

    let resolvedBrandId = query.brandId ? String(query.brandId) : null;
    if (resolvedBrandId) {
      const brand = await prisma.brand.findFirst({
        where: {
          OR: [{ id: resolvedBrandId }, { slug: resolvedBrandId }],
          isActive: true,
          deletedAt: null,
        },
        select: { id: true },
      });
      if (!brand) {
        return { items: [], meta: buildPaginationMeta({ total: 0, page, limit }) };
      }
      resolvedBrandId = brand.id;
    }

    const where = {
      status: 'ACTIVE',
      deletedAt: null,
      ...channelVisibilityWhere(channel),
      ...(categoryIds ? { categoryId: { in: categoryIds } } : {}),
      ...(resolvedBrandId ? { brandId: resolvedBrandId } : {}),
      ...(query.featured === 'true' ? { isFeatured: true } : {}),
      ...(query.bestSeller === 'true' ? { isBestSeller: true } : {}),
      ...(query.newArrival === 'true' ? { isNewArrival: true } : {}),
      ...(query.minPrice !== undefined && query.minPrice !== ''
        ? { basePrice: { gte: Number(query.minPrice) } }
        : {}),
      ...(query.maxPrice !== undefined && query.maxPrice !== ''
        ? {
            basePrice: {
              ...(query.minPrice !== undefined && query.minPrice !== '' ? { gte: Number(query.minPrice) } : {}),
              lte: Number(query.maxPrice),
            },
          }
        : {}),
      ...(query.availability === 'in_stock'
        ? {
            variants: {
              some: {
                isActive: true,
                deletedAt: null,
                inventory: { some: { quantityOnHand: { gt: 0 } } },
              },
            },
          }
        : {}),
      ...(query.search && String(query.search).trim()
        ? {
            OR: [
              { name: { contains: String(query.search).trim(), mode: 'insensitive' } },
              { shortDescription: { contains: String(query.search).trim(), mode: 'insensitive' } },
              { skuPrefix: { contains: String(query.search).trim(), mode: 'insensitive' } },
              { tags: { has: String(query.search).trim() } },
            ],
          }
        : {}),
    };

    const sortDir = query.sortOrder === 'asc' ? 'asc' : 'desc';
    let orderBy = { createdAt: 'desc' };
    switch (query.sortBy) {
      case 'price_asc':
        orderBy = { basePrice: 'asc' };
        break;
      case 'price_desc':
        orderBy = { basePrice: 'desc' };
        break;
      case 'rating':
        orderBy = { averageRating: 'desc' };
        break;
      case 'name':
        orderBy = { name: sortDir };
        break;
      case 'newest':
      default:
        orderBy = { createdAt: sortDir };
        break;
    }

    const findArgs = {
      where,
      orderBy,
      take: limit,
      include: productInclude,
      ...(query.cursor ? { cursor: { id: String(query.cursor) }, skip: 1 } : { skip }),
    };

    const [rows, total] = await Promise.all([
      prisma.product.findMany(findArgs),
      prisma.product.count({ where }),
    ]);

    const items = rows.map(buildProductSummary);
    const nextCursor = items.length === limit ? items[items.length - 1].id : null;
    return {
      items,
      meta: {
        ...buildPaginationMeta({ total, page, limit }),
        nextCursor,
        catalogVersion: getCatalogVersion(),
      },
    };
  });
};

const getStorefrontProduct = async (idOrSlug, query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const cacheKey = `product:${channel}:${idOrSlug}`;
  const product = await getOrSetCatalogCache(cacheKey, CACHE_TTL_MS, async () => {
    const row = await prisma.product.findFirst({
      where: {
        OR: [{ id: String(idOrSlug) }, { slug: String(idOrSlug) }],
        status: 'ACTIVE',
        deletedAt: null,
        ...channelVisibilityWhere(channel),
      },
      include: productInclude,
    });
    if (!row) return null;

    const relatedRows = await prisma.product.findMany({
      where: {
        id: { not: row.id },
        status: 'ACTIVE',
        deletedAt: null,
        ...channelVisibilityWhere(channel),
        ...(row.categoryId ? { categoryId: row.categoryId } : {}),
      },
      take: 4,
      orderBy: { createdAt: 'desc' },
      include: productInclude,
    });

    return {
      ...buildProductSummary(row),
      relatedProducts: relatedRows.map(buildProductSummary),
    };
  });

  if (!product) throw new AppError('Product not found or unavailable', 404);
  return product;
};

const getStorefrontCategoryDetail = async (idOrSlug, query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const category = await prisma.category.findFirst({
    where: {
      OR: [{ id: String(idOrSlug) }, { slug: String(idOrSlug) }],
      isActive: true,
      deletedAt: null,
      ...channelEntityVisibilityWhere(channel),
    },
    include: {
      children: {
        where: { isActive: true, deletedAt: null, ...channelEntityVisibilityWhere(channel) },
        orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
      },
    },
  });
  if (!category) throw new AppError('Category not found', 404);
  const products = await listStorefrontProducts({ ...query, categoryId: category.id });
  return { category, products: products.items, meta: products.meta };
};

const getStorefrontBrandDetail = async (idOrSlug, query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const brand = await prisma.brand.findFirst({
    where: {
      OR: [{ id: String(idOrSlug) }, { slug: String(idOrSlug) }],
      isActive: true,
      deletedAt: null,
      ...channelEntityVisibilityWhere(channel),
    },
  });
  if (!brand) throw new AppError('Brand not found', 404);
  const products = await listStorefrontProducts({ ...query, brandId: brand.id });
  return { brand, products: products.items, meta: products.meta };
};

const getStorefrontHome = async (query = {}) => {
  const channel = query.channel === 'ECOM_APP' ? 'ECOM_APP' : 'ECOM_WEB';
  const cacheKey = `home:${channel}`;
  return getOrSetCatalogCache(cacheKey, CACHE_TTL_MS, async () => {
    const [banners, categories, brands, featured, newArrivals, bestSellers, activeOffers] = await Promise.all([
      marketingModule.services.getBanners({}),
      listStorefrontCategories({ channel }),
      listStorefrontBrands({ channel }),
      listStorefrontProducts({ channel, featured: 'true', limit: 8, page: 1 }),
      listStorefrontProducts({ channel, newArrival: 'true', limit: 8, page: 1 }),
      listStorefrontProducts({ channel, bestSeller: 'true', limit: 8, page: 1 }),
      offersModule.services.listActiveOffers(10),
    ]);

    return {
      catalogVersion: getCatalogVersion(),
      banners,
      categories,
      featuredCategories: categories.filter((c) => c.isFeatured),
      brands,
      featuredBrands: brands.filter((b) => b.isFeatured),
      featuredProducts: featured.items,
      newArrivals: newArrivals.items,
      bestSellers: bestSellers.items,
      activeOffers,
    };
  });
};

module.exports = {
  getStorefrontHome,
  listStorefrontProducts,
  getStorefrontProduct,
  listStorefrontCategories,
  getStorefrontCategoryDetail,
  listStorefrontBrands,
  getStorefrontBrandDetail,
};
