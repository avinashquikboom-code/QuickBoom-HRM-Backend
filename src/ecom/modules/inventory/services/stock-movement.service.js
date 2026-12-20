const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const inventoryRepo = require('../repositories/inventory.repository');

const listMovements = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const { items, total } = await inventoryRepo.listMovements({
    warehouseId: query.warehouseId,
    variantId: query.variantId,
    productId: query.productId,
    type: query.movementType || query.type,
    reference: query.reference,
    search: query.search,
    startDate: query.startDate,
    endDate: query.endDate,
    sortOrder: query.sortOrder || 'desc',
    skip,
    limit,
  });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getMovementById = async (id) => {
  const movement = await prisma.stockMovement.findUnique({
    where: { id },
    include: {
      warehouse: { select: { id: true, code: true, name: true } },
      variant: {
        select: {
          id: true,
          sku: true,
          title: true,
          product: { select: { id: true, name: true } },
        },
      },
      createdBy: { select: { id: true, fullName: true, email: true } },
    },
  });
  if (!movement) throw new AppError('Stock movement not found', 404);
  return movement;
};

const escapeCsv = (val) => {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
};

const exportMovementsCsv = async (query = {}) => {
  const { items } = await inventoryRepo.listMovements({
    warehouseId: query.warehouseId,
    variantId: query.variantId,
    productId: query.productId,
    type: query.movementType || query.type,
    reference: query.reference,
    search: query.search,
    startDate: query.startDate,
    endDate: query.endDate,
    sortOrder: query.sortOrder || 'desc',
    skip: 0,
    limit: 5000,
  });

  const headers = [
    'Movement ID',
    'Date & Time',
    'Product',
    'Variant',
    'SKU',
    'Warehouse',
    'Movement Type',
    'Quantity Change',
    'Previous Quantity',
    'New Quantity',
    'Reference Type',
    'Reference ID',
    'Reason / Note',
    'Performed By',
  ];

  const rows = items.map((m) => [
    m.id,
    m.createdAt ? new Date(m.createdAt).toISOString() : '',
    m.variant?.product?.name || '',
    m.variant?.title || '',
    m.variant?.sku || '',
    m.warehouse?.name || '',
    m.type,
    m.quantityDelta,
    m.previousQuantity ?? '',
    m.balanceAfter,
    m.referenceType || '',
    m.referenceId || '',
    m.adjustmentReason || m.note || '',
    m.createdBy?.fullName || m.createdBy?.email || 'System',
  ]);

  return [headers.map(escapeCsv).join(','), ...rows.map((r) => r.map(escapeCsv).join(','))].join('\n');
};

module.exports = {
  listMovements,
  getMovementById,
  exportMovementsCsv,
};
