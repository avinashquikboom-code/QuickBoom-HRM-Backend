const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const inventoryModule = require('../../inventory');

const listByProduct = (productId) =>
  prisma.productVariant.findMany({
    where: { productId, deletedAt: null },
    orderBy: { createdAt: 'asc' },
    include: {
      barcodes: true,
      inventory: { include: { warehouse: { select: { id: true, code: true, name: true } } } },
    },
  });

const createVariant = async (productId, payload, actorId) => {
  const product = await prisma.product.findFirst({ where: { id: productId, deletedAt: null } });
  if (!product) throw new AppError('Product not found', 404);

  if (Number(payload.sellingPrice) < 0 || Number(payload.mrp) < 0) {
    throw new AppError('Variant prices cannot be negative', 400);
  }

  const existingSku = await prisma.productVariant.findUnique({ where: { sku: payload.sku } });
  if (existingSku) throw new AppError(`SKU "${payload.sku}" already exists`, 409);

  if (payload.barcode) {
    const existingBarcode = await prisma.barcode.findUnique({ where: { code: payload.barcode } });
    if (existingBarcode) throw new AppError(`Barcode "${payload.barcode}" already assigned`, 409);
  }

  const created = await prisma.$transaction(async (tx) => {
    const variant = await tx.productVariant.create({
      data: {
        productId,
        sku: payload.sku,
        title: payload.title || [payload.size, payload.color].filter(Boolean).join(' / ') || 'Default',
        size: payload.size || null,
        color: payload.color || null,
        ageGroup: payload.ageGroup || null,
        mrp: payload.mrp ?? product.mrp,
        sellingPrice: payload.sellingPrice ?? product.basePrice,
        costPrice: payload.costPrice ?? product.costPrice ?? 0,
        images: payload.images || [],
        isActive: payload.isActive ?? true,
      },
    });

    if (payload.barcode) {
      await tx.barcode.create({
        data: {
          code: payload.barcode,
          format: payload.barcodeFormat || 'CODE128',
          variantId: variant.id,
          isPrimary: true,
        },
      });
    }

    if (payload.initialStock !== undefined && Number(payload.initialStock) > 0) {
      const wh = payload.warehouseId
        ? await tx.warehouse.findUnique({ where: { id: payload.warehouseId } })
        : await tx.warehouse.findFirst({ where: { isActive: true } });
      if (wh) {
        await inventoryModule.services.adjustStockTx(tx, {
          warehouseId: wh.id,
          variantId: variant.id,
          delta: Number(payload.initialStock),
          type: 'STOCK_IN',
          userId: actorId,
          referenceType: 'PRODUCT_INIT',
          referenceId: productId,
          note: 'Initial stock on variant creation',
        });
      }
    }

    return tx.productVariant.findUnique({
      where: { id: variant.id },
      include: { barcodes: true, inventory: true },
    });
  });

  await auditLogService.record({
    actorId,
    action: 'VARIANT_CREATED',
    module: 'Products',
    entityType: 'ProductVariant',
    entityId: created.id,
    description: `Created variant ${created.sku} for "${product.name}"`,
    afterData: created,
  });

  return created;
};

const updateVariant = async (productId, variantId, payload, actorId) => {
  const existing = await prisma.productVariant.findFirst({
    where: { id: variantId, productId, deletedAt: null },
    include: { barcodes: true },
  });
  if (!existing) throw new AppError('Variant not found', 404);

  if (payload.sku && payload.sku !== existing.sku) {
    const dup = await prisma.productVariant.findUnique({ where: { sku: payload.sku } });
    if (dup) throw new AppError(`SKU "${payload.sku}" already exists`, 409);
  }

  const updated = await prisma.productVariant.update({
    where: { id: variantId },
    data: {
      ...(payload.sku !== undefined ? { sku: payload.sku } : {}),
      ...(payload.title !== undefined ? { title: payload.title } : {}),
      ...(payload.size !== undefined ? { size: payload.size } : {}),
      ...(payload.color !== undefined ? { color: payload.color } : {}),
      ...(payload.ageGroup !== undefined ? { ageGroup: payload.ageGroup } : {}),
      ...(payload.mrp !== undefined ? { mrp: payload.mrp } : {}),
      ...(payload.sellingPrice !== undefined ? { sellingPrice: payload.sellingPrice } : {}),
      ...(payload.costPrice !== undefined ? { costPrice: payload.costPrice } : {}),
      ...(payload.images !== undefined ? { images: payload.images } : {}),
      ...(typeof payload.isActive === 'boolean' ? { isActive: payload.isActive } : {}),
    },
    include: { barcodes: true, inventory: true },
  });

  await auditLogService.record({
    actorId,
    action: 'VARIANT_UPDATED',
    module: 'Products',
    entityType: 'ProductVariant',
    entityId: updated.id,
    description: `Updated variant ${updated.sku}`,
    beforeData: existing,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const deleteVariant = async (productId, variantId, actorId) => {
  const existing = await prisma.productVariant.findFirst({
    where: { id: variantId, productId, deletedAt: null },
  });
  if (!existing) throw new AppError('Variant not found', 404);

  await prisma.productVariant.update({
    where: { id: variantId },
    data: { deletedAt: new Date(), isActive: false },
  });

  await auditLogService.record({
    actorId,
    action: 'VARIANT_ARCHIVED',
    module: 'Products',
    entityType: 'ProductVariant',
    entityId: variantId,
    description: `Archived variant ${existing.sku}`,
  });
};

module.exports = {
  listByProduct,
  createVariant,
  updateVariant,
  deleteVariant,
};
