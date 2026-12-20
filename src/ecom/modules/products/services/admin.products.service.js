const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const storageService = require('../../../common/services/storageService');
const inventoryModule = require('../../inventory');

const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || `product-${Date.now()}`;

const getStats = async () => {
  const [totalProducts, activeProducts, draftProducts, archivedProducts, invRows] = await Promise.all([
    prisma.product.count({ where: { deletedAt: null } }),
    prisma.product.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.product.count({ where: { deletedAt: null, status: 'DRAFT' } }),
    prisma.product.count({ where: { OR: [{ deletedAt: { not: null } }, { status: 'ARCHIVED' }] } }),
    prisma.inventory.findMany({
      where: { variant: { deletedAt: null, product: { deletedAt: null } } },
      select: { quantityOnHand: true, lowStockThreshold: true, variant: { select: { productId: true } } },
    }),
  ]);

  const productStock = new Map();
  for (const r of invRows) {
    const pid = r.variant.productId;
    const prev = productStock.get(pid) || { total: 0, threshold: r.lowStockThreshold || 5 };
    prev.total += r.quantityOnHand;
    productStock.set(pid, prev);
  }

  let outOfStock = 0;
  let lowStock = 0;
  for (const s of productStock.values()) {
    if (s.total <= 0) outOfStock += 1;
    else if (s.total <= s.threshold) lowStock += 1;
  }

  return {
    totalProducts,
    activeProducts,
    draftProducts,
    outOfStock,
    lowStock,
    archivedProducts,
  };
};

const listAdminProducts = async (query) => {
  const { page, limit, skip, cursor } = parsePagination(query);
  const where = {
    ...(query.status === 'ARCHIVED'
      ? { OR: [{ status: 'ARCHIVED' }, { deletedAt: { not: null } }] }
      : query.status
        ? { status: query.status, deletedAt: null }
        : { deletedAt: null }),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.brandId ? { brandId: query.brandId } : {}),
  };

  if (query.minPrice || query.maxPrice) {
    where.basePrice = {};
    if (query.minPrice) where.basePrice.gte = Number(query.minPrice);
    if (query.maxPrice) where.basePrice.lte = Number(query.maxPrice);
  }

  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { slug: { contains: q, mode: 'insensitive' } },
      { skuPrefix: { contains: q, mode: 'insensitive' } },
      { variants: { some: { sku: { contains: q, mode: 'insensitive' } } } },
      { variants: { some: { barcodes: { some: { code: { contains: q, mode: 'insensitive' } } } } } },
    ];
  }

  if (query.stockStatus === 'OUT_OF_STOCK') {
    where.variants = { every: { inventory: { every: { quantityOnHand: { lte: 0 } } } } };
  } else if (query.stockStatus === 'LOW_STOCK') {
    where.variants = { some: { inventory: { some: { quantityOnHand: { gt: 0, lte: 5 } } } } };
  }

  const sortField = ['name', 'basePrice', 'createdAt', 'updatedAt'].includes(query.sortBy)
    ? query.sortBy
    : 'createdAt';
  const sortOrder = query.sortOrder === 'asc' ? 'asc' : 'desc';

  const [items, total] = await Promise.all([
    prisma.product.findMany({
      where,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : { skip }),
      take: limit,
      orderBy: { [sortField]: sortOrder },
      select: {
        id: true,
        name: true,
        slug: true,
        skuPrefix: true,
        basePrice: true,
        mrp: true,
        costPrice: true,
        taxRate: true,
        status: true,
        images: true,
        websiteVisible: true,
        appVisible: true,
        isFeatured: true,
        createdAt: true,
        updatedAt: true,
        category: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        variants: {
          where: { deletedAt: null },
          select: {
            id: true,
            sku: true,
            sellingPrice: true,
            barcodes: { select: { code: true }, take: 1 },
            inventory: { select: { quantityOnHand: true } },
          },
        },
      },
    }),
    prisma.product.count({ where }),
  ]);

  const enriched = items.map((p) => {
    const totalStock = p.variants.reduce(
      (sum, v) => sum + v.inventory.reduce((s, inv) => s + inv.quantityOnHand, 0),
      0
    );
    return {
      ...p,
      primarySku: p.variants[0]?.sku || p.skuPrefix || '—',
      primaryBarcode: p.variants[0]?.barcodes?.[0]?.code || '—',
      variantCount: p.variants.length,
      totalStock,
    };
  });

  const nextCursor = items.length === limit ? items[items.length - 1].id : null;
  return {
    items: enriched,
    meta: buildPaginationMeta({ total, page, limit, nextCursor }),
  };
};

const getAdminProduct = async (id) => {
  const product = await prisma.product.findFirst({
    where: { id },
    include: {
      category: true,
      brand: true,
      productImages: { orderBy: { sortOrder: 'asc' } },
      variants: {
        where: { deletedAt: null },
        include: {
          barcodes: true,
          inventory: { include: { warehouse: { select: { id: true, code: true, name: true } } } },
        },
      },
    },
  });
  if (!product) throw new AppError('Product not found', 404);
  return product;
};

const createAdminProduct = async (payload, actorId) => {
  if (Number(payload.basePrice) < 0 || Number(payload.mrp) < 0) {
    throw new AppError('Product price and MRP cannot be negative', 400);
  }

  const slug = payload.slug ? slugify(payload.slug) : slugify(payload.name);
  const existingSlug = await prisma.product.findUnique({ where: { slug } });
  if (existingSlug) throw new AppError(`Product slug "${slug}" already exists`, 409);

  const variantsInput = Array.isArray(payload.variants) ? payload.variants : [];
  for (const v of variantsInput) {
    const dupSku = await prisma.productVariant.findUnique({ where: { sku: v.sku } });
    if (dupSku) throw new AppError(`Duplicate SKU "${v.sku}"`, 409);
    if (v.barcode) {
      const dupBc = await prisma.barcode.findUnique({ where: { code: v.barcode } });
      if (dupBc) throw new AppError(`Duplicate barcode "${v.barcode}"`, 409);
    }
  }

  const created = await prisma.$transaction(async (tx) => {
    const product = await tx.product.create({
      data: {
        name: payload.name,
        slug,
        skuPrefix: payload.skuPrefix || null,
        shortDescription: payload.shortDescription || null,
        description: payload.description || null,
        productType: payload.productType || 'PHYSICAL',
        categoryId: payload.categoryId || null,
        subCategoryId: payload.subCategoryId || null,
        brandId: payload.brandId || null,
        basePrice: payload.basePrice,
        mrp: payload.mrp,
        costPrice: payload.costPrice ?? 0,
        discount: payload.discount ?? 0,
        discountType: payload.discountType || 'NONE',
        taxCategory: payload.taxCategory || 'STANDARD',
        taxRate: payload.taxRate ?? 0,
        trackInventory: payload.trackInventory ?? true,
        allowBackorders: payload.allowBackorders ?? false,
        status: payload.status || 'ACTIVE',
        images: payload.images || [],
        tags: payload.tags || [],
        attributes: payload.attributes || {},
        isFeatured: payload.isFeatured ?? false,
        isBestSeller: payload.isBestSeller ?? false,
        isNewArrival: payload.isNewArrival ?? true,
        websiteVisible: payload.websiteVisible ?? true,
        appVisible: payload.appVisible ?? true,
        seoTitle: payload.seoTitle || null,
        seoDescription: payload.seoDescription || null,
        seoKeywords: payload.seoKeywords || [],
      },
    });

    if (Array.isArray(payload.images) && payload.images.length) {
      await tx.productImage.createMany({
        data: payload.images.map((url, idx) => ({
          productId: product.id,
          url,
          isPrimary: idx === 0,
          sortOrder: idx,
        })),
      });
    }

    const defaultWh = payload.warehouseId
      ? await tx.warehouse.findUnique({ where: { id: payload.warehouseId } })
      : await tx.warehouse.findFirst({ where: { isActive: true } });

    for (const v of variantsInput) {
      const variant = await tx.productVariant.create({
        data: {
          productId: product.id,
          sku: v.sku,
          title: v.title || [v.size, v.color].filter(Boolean).join(' / ') || 'Default',
          size: v.size || null,
          color: v.color || null,
          ageGroup: v.ageGroup || null,
          mrp: v.mrp ?? payload.mrp,
          sellingPrice: v.sellingPrice ?? payload.basePrice,
          costPrice: v.costPrice ?? payload.costPrice ?? 0,
          isActive: v.isActive ?? true,
        },
      });

      if (v.barcode) {
        await tx.barcode.create({
          data: { code: v.barcode, format: 'CODE128', variantId: variant.id, isPrimary: true },
        });
      }

      if (defaultWh && Number(v.stock || 0) > 0) {
        await inventoryModule.services.adjustStockTx(tx, {
          warehouseId: defaultWh.id,
          variantId: variant.id,
          delta: Number(v.stock),
          type: 'STOCK_IN',
          userId: actorId,
          referenceType: 'PRODUCT_INIT',
          referenceId: product.id,
          note: 'Initial stock on product creation',
        });
      }
    }

    return product;
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_CREATED',
    module: 'Products',
    entityType: 'Product',
    entityId: created.id,
    description: `Created product "${created.name}" (${created.status})`,
    afterData: created,
  });

  return getAdminProduct(created.id);
};

const updateAdminProduct = async (id, payload, actorId) => {
  const before = await getAdminProduct(id);
  if (payload.basePrice !== undefined && Number(payload.basePrice) < 0) {
    throw new AppError('Selling price cannot be negative', 400);
  }
  if (payload.mrp !== undefined && Number(payload.mrp) < 0) {
    throw new AppError('MRP cannot be negative', 400);
  }

  const updateFields = {};
  const allowedKeys = [
    'name', 'slug', 'skuPrefix', 'shortDescription', 'description', 'productType',
    'categoryId', 'subCategoryId', 'brandId', 'basePrice', 'mrp', 'costPrice',
    'discount', 'discountType', 'taxCategory', 'taxRate', 'trackInventory',
    'allowBackorders', 'status', 'images', 'tags', 'attributes', 'isFeatured',
    'isBestSeller', 'isNewArrival', 'websiteVisible', 'appVisible',
    'seoTitle', 'seoDescription', 'seoKeywords',
  ];
  for (const key of allowedKeys) {
    if (payload[key] !== undefined) updateFields[key] = payload[key];
  }
  if (updateFields.slug) updateFields.slug = slugify(updateFields.slug);

  const updated = await prisma.product.update({
    where: { id },
    data: updateFields,
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_UPDATED',
    module: 'Products',
    entityType: 'Product',
    entityId: id,
    description: `Updated product "${updated.name}"`,
    beforeData: before,
    afterData: updated,
    useDiff: true,
  });

  return getAdminProduct(id);
};

const updateProductStatus = async (id, status, actorId) => {
  const before = await getAdminProduct(id);
  const updated = await prisma.product.update({
    where: { id },
    data: { status, ...(status === 'ARCHIVED' ? { deletedAt: new Date() } : { deletedAt: null }) },
  });

  await auditLogService.record({
    actorId,
    action: status === 'ACTIVE' ? 'PRODUCT_PUBLISHED' : status === 'ARCHIVED' ? 'PRODUCT_ARCHIVED' : 'PRODUCT_UNPUBLISHED',
    module: 'Products',
    entityType: 'Product',
    entityId: id,
    description: `Changed product "${updated.name}" status ${before.status} -> ${status}`,
    beforeData: { status: before.status },
    afterData: { status },
    useDiff: true,
  });

  return getAdminProduct(id);
};

const duplicateProduct = async (id, actorId) => {
  const src = await getAdminProduct(id);
  const suffix = Date.now().toString().slice(-5);
  const cloned = await createAdminProduct(
    {
      name: `${src.name} (Copy)`,
      slug: `${src.slug}-copy-${suffix}`,
      skuPrefix: src.skuPrefix ? `${src.skuPrefix}-CP` : null,
      shortDescription: src.shortDescription,
      description: src.description,
      productType: src.productType,
      categoryId: src.categoryId,
      brandId: src.brandId,
      basePrice: Number(src.basePrice),
      mrp: Number(src.mrp),
      costPrice: Number(src.costPrice),
      taxRate: Number(src.taxRate),
      status: 'DRAFT',
      images: src.images,
      tags: src.tags,
      attributes: src.attributes,
      variants: src.variants.map((v, idx) => ({
        sku: `${v.sku}-CP${suffix}${idx}`,
        title: v.title,
        size: v.size,
        color: v.color,
        mrp: Number(v.mrp),
        sellingPrice: Number(v.sellingPrice),
        costPrice: Number(v.costPrice),
      })),
    },
    actorId
  );

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_DUPLICATED',
    module: 'Products',
    entityType: 'Product',
    entityId: cloned.id,
    description: `Duplicated product "${src.name}" to "${cloned.name}"`,
  });

  return cloned;
};

const bulkArchive = async (ids, actorId) => {
  const res = await prisma.product.updateMany({
    where: { id: { in: ids } },
    data: { status: 'ARCHIVED', deletedAt: new Date() },
  });
  await auditLogService.record({
    actorId,
    action: 'PRODUCTS_BULK_ARCHIVED',
    module: 'Products',
    entityType: 'Product',
    description: `Bulk archived ${res.count} product(s)`,
    metadata: { ids },
  });
  return { count: res.count };
};

const bulkUpdate = async (ids, data, actorId) => {
  const res = await prisma.product.updateMany({
    where: { id: { in: ids } },
    data,
  });
  await auditLogService.record({
    actorId,
    action: 'PRODUCTS_BULK_UPDATED',
    module: 'Products',
    entityType: 'Product',
    description: `Bulk updated ${res.count} product(s)`,
    metadata: { ids, data },
  });
  return { count: res.count };
};

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024;
const MAX_PRODUCT_IMAGES = 10;

const syncProductImagesJsonTx = async (tx, productId) => {
  const allImgs = await tx.productImage.findMany({
    where: { productId },
    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  await tx.product.update({
    where: { id: productId },
    data: { images: allImgs.map((i) => i.url) },
  });
  return allImgs;
};

const listProductImages = async (productId) => {
  await getAdminProduct(productId);
  return prisma.productImage.findMany({
    where: { productId },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
};

const uploadProductImage = async (productId, file, { altText, isPrimary } = {}, actorId) => {
  const product = await getAdminProduct(productId);
  if (!file) throw new AppError('Image file is required', 400);
  if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
    throw new AppError('Invalid image format. Allowed: JPG, JPEG, PNG, WebP', 400);
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    throw new AppError('Image size must be 5MB or less', 400);
  }
  if (product.productImages.length >= MAX_PRODUCT_IMAGES) {
    throw new AppError(`Maximum ${MAX_PRODUCT_IMAGES} images allowed per product`, 400);
  }

  const uploaded = await storageService.uploadFile(file, 'products');
  const nextSort = product.productImages.length;
  const makePrimary = isPrimary === true || isPrimary === 'true' || product.productImages.length === 0;

  const img = await prisma.$transaction(async (tx) => {
    if (makePrimary) {
      await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
    }
    const created = await tx.productImage.create({
      data: {
        productId,
        url: uploaded.url,
        storageKey: uploaded.key || null,
        fileName: file.originalname || null,
        mimeType: file.mimetype || null,
        fileSize: file.size || null,
        altText: altText || product.name,
        isPrimary: makePrimary,
        sortOrder: nextSort,
      },
    });
    await syncProductImagesJsonTx(tx, productId);
    return created;
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_IMAGE_UPLOADED',
    module: 'Products',
    entityType: 'ProductImage',
    entityId: img.id,
    description: `Uploaded image "${file.originalname || img.id}" for "${product.name}"`,
  });

  return img;
};

const replaceOrUpdateProductImage = async (productId, imageId, file, body = {}, actorId) => {
  const existing = await prisma.productImage.findFirst({ where: { id: imageId, productId } });
  if (!existing) throw new AppError('Product image not found', 404);

  let uploadMeta = {};
  if (file) {
    if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
      throw new AppError('Invalid image format. Allowed: JPG, JPEG, PNG, WebP', 400);
    }
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      throw new AppError('Image size must be 5MB or less', 400);
    }
    const uploaded = await storageService.uploadFile(file, 'products');
    uploadMeta = {
      url: uploaded.url,
      storageKey: uploaded.key || null,
      fileName: file.originalname || null,
      mimeType: file.mimetype || null,
      fileSize: file.size || null,
    };
  }

  const makePrimary = body.isPrimary === true || body.isPrimary === 'true';

  const updated = await prisma.$transaction(async (tx) => {
    if (makePrimary) {
      await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
    }
    const row = await tx.productImage.update({
      where: { id: imageId },
      data: {
        ...uploadMeta,
        ...(body.altText !== undefined ? { altText: body.altText } : {}),
        ...(body.isPrimary !== undefined ? { isPrimary: makePrimary } : {}),
      },
    });
    await syncProductImagesJsonTx(tx, productId);
    return row;
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_IMAGE_UPDATED',
    module: 'Products',
    entityType: 'ProductImage',
    entityId: imageId,
    description: `Updated image ${imageId} for product ${productId}`,
  });

  return updated;
};

const setPrimaryProductImage = async (productId, imageId, actorId) => {
  const existing = await prisma.productImage.findFirst({ where: { id: imageId, productId } });
  if (!existing) throw new AppError('Product image not found', 404);

  const updated = await prisma.$transaction(async (tx) => {
    await tx.productImage.updateMany({ where: { productId }, data: { isPrimary: false } });
    const row = await tx.productImage.update({
      where: { id: imageId },
      data: { isPrimary: true },
    });
    await syncProductImagesJsonTx(tx, productId);
    return row;
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_PRIMARY_IMAGE_CHANGED',
    module: 'Products',
    entityType: 'ProductImage',
    entityId: imageId,
    description: `Set primary image ${imageId} for product ${productId}`,
  });

  return updated;
};

const deleteProductImage = async (productId, imageId, actorId) => {
  const existing = await prisma.productImage.findFirst({ where: { id: imageId, productId } });
  if (!existing) throw new AppError('Product image not found', 404);

  await prisma.$transaction(async (tx) => {
    await tx.productImage.delete({ where: { id: imageId } });
    const remaining = await tx.productImage.findMany({
      where: { productId },
      orderBy: { sortOrder: 'asc' },
    });
    if (existing.isPrimary && remaining.length > 0) {
      await tx.productImage.update({
        where: { id: remaining[0].id },
        data: { isPrimary: true },
      });
    }
    await syncProductImagesJsonTx(tx, productId);
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_IMAGE_DELETED',
    module: 'Products',
    entityType: 'ProductImage',
    entityId: imageId,
    description: `Deleted image ${imageId} from product ${productId}`,
  });
};

const reorderProductImages = async (productId, orderedIds, actorId) => {
  await getAdminProduct(productId);
  await prisma.$transaction(async (tx) => {
    for (let i = 0; i < orderedIds.length; i += 1) {
      await tx.productImage.updateMany({
        where: { id: orderedIds[i], productId },
        data: { sortOrder: i },
      });
    }
    await syncProductImagesJsonTx(tx, productId);
  });

  await auditLogService.record({
    actorId,
    action: 'PRODUCT_IMAGES_REORDERED',
    module: 'Products',
    entityType: 'Product',
    entityId: productId,
    description: `Reordered images for product ${productId}`,
  });
};

const lookupBarcode = async (code) => {
  const bc = await prisma.barcode.findUnique({
    where: { code },
    include: {
      variant: {
        include: {
          product: { include: { category: true, brand: true } },
          inventory: true,
        },
      },
    },
  });
  if (!bc) throw new AppError(`Barcode "${code}" not found`, 404);
  return bc;
};

const assignBarcode = async (productId, { variantId, code, format = 'CODE128' }, actorId) => {
  const variant = await prisma.productVariant.findFirst({ where: { id: variantId, productId } });
  if (!variant) throw new AppError('Variant not found for this product', 404);
  const existing = await prisma.barcode.findUnique({ where: { code } });
  if (existing) throw new AppError(`Barcode "${code}" is already assigned`, 409);

  const created = await prisma.barcode.create({
    data: { code, format, variantId, isPrimary: true },
  });

  await auditLogService.record({
    actorId,
    action: 'BARCODE_ASSIGNED',
    module: 'Products',
    entityType: 'Barcode',
    entityId: created.id,
    description: `Assigned barcode ${code} to variant ${variant.sku}`,
    afterData: created,
  });

  return created;
};

module.exports = {
  getStats,
  listAdminProducts,
  getAdminProduct,
  createAdminProduct,
  updateAdminProduct,
  updateProductStatus,
  duplicateProduct,
  bulkArchive,
  bulkUpdate,
  listProductImages,
  uploadProductImage,
  replaceOrUpdateProductImage,
  setPrimaryProductImage,
  deleteProductImage,
  reorderProductImages,
  lookupBarcode,
  assignBarcode,
};
