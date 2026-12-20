const { prisma } = require('../../../common/config/database');
const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const adminEcomService = require('../services/admin.ecommerce.service');

const dashboard = asyncHandler(async (req, res) => {
  const data = await adminEcomService.getDashboardStats(req.query);
  return apiResponse.success(res, { message: 'Admin ecommerce dashboard', data });
});

const listProducts = asyncHandler(async (req, res) => {
  const { items, meta } = await adminEcomService.productsService.listProducts({
    ...req.query,
    status: req.query.status || undefined,
  });
  return apiResponse.success(res, { message: 'Products retrieved', data: items, meta });
});

const getProduct = asyncHandler(async (req, res) => {
  const data = await adminEcomService.productsService.getProduct(req.params.id);
  return apiResponse.success(res, { message: 'Product retrieved', data });
});

const createProduct = asyncHandler(async (req, res) => {
  const data = await adminEcomService.productsService.createProduct(req.body);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'PRODUCT_CREATED',
    module: 'Products',
    entityType: 'Product',
    entityId: data.id,
    description: `Created product "${data.name}"`,
    afterData: data,
  });
  return apiResponse.created(res, { message: 'Product created', data });
});

const updateProduct = asyncHandler(async (req, res) => {
  const before = await adminEcomService.productsService.getProduct(req.params.id).catch(() => null);
  const data = await adminEcomService.productsService.updateProduct(req.params.id, req.body);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'PRODUCT_UPDATED',
    module: 'Products',
    entityType: 'Product',
    entityId: data.id,
    description: `Updated product "${data.name}"`,
    beforeData: before,
    afterData: data,
    useDiff: true,
  });
  return apiResponse.success(res, { message: 'Product updated', data });
});

const deleteProduct = asyncHandler(async (req, res) => {
  await adminEcomService.productsService.deleteProduct(req.params.id);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'PRODUCT_ARCHIVED',
    module: 'Products',
    entityType: 'Product',
    entityId: req.params.id,
    description: `Archived product ${req.params.id}`,
  });
  return apiResponse.success(res, { message: 'Product archived' });
});

const listCategories = asyncHandler(async (_req, res) => {
  const data = await prisma.category.findMany({
    where: { deletedAt: null },
    orderBy: [{ displayOrder: 'asc' }, { name: 'asc' }],
    include: { _count: { select: { products: true } }, children: true },
  });
  return apiResponse.success(res, { message: 'Categories retrieved', data });
});

const createCategory = asyncHandler(async (req, res) => {
  const data = await prisma.category.create({ data: req.body });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'CATEGORY_CREATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: data.id,
    description: `Created category "${data.name}"`,
    afterData: data,
  });
  return apiResponse.created(res, { message: 'Category created', data });
});

const updateCategory = asyncHandler(async (req, res) => {
  const before = await prisma.category.findUnique({ where: { id: req.params.id } });
  const data = await prisma.category.update({ where: { id: req.params.id }, data: req.body });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'CATEGORY_UPDATED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: data.id,
    description: `Updated category "${data.name}"`,
    beforeData: before,
    afterData: data,
    useDiff: true,
  });
  return apiResponse.success(res, { message: 'Category updated', data });
});

const deleteCategory = asyncHandler(async (req, res) => {
  await adminEcomService.deleteCategorySafe(req.params.id);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'CATEGORY_ARCHIVED',
    module: 'Categories & Brands',
    entityType: 'Category',
    entityId: req.params.id,
    description: `Archived category ${req.params.id}`,
  });
  return apiResponse.success(res, { message: 'Category archived' });
});

const listOrders = asyncHandler(async (req, res) => {
  const { items, meta } = await adminEcomService.listAdminOrders(req.query);
  return apiResponse.success(res, { message: 'Orders retrieved', data: items, meta });
});

const orderStats = asyncHandler(async (req, res) => {
  const data = await adminEcomService.getAdminOrderStats(req.query);
  return apiResponse.success(res, { message: 'Order statistics retrieved', data });
});

const exportOrders = asyncHandler(async (req, res) => {
  const { items } = await adminEcomService.listAdminOrders({ ...req.query, page: 1, limit: 2000 });
  const escapeCsv = (val) => {
    if (val === null || val === undefined) return '""';
    let s = String(val).replace(/"/g, '""');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s}"`;
  };
  const headers = [
    'Order Number',
    'Order Date',
    'Customer Name',
    'Customer Email',
    'Customer Phone',
    'Channel',
    'Order Status',
    'Payment Status',
    'Subtotal',
    'Discount',
    'Tax',
    'Shipping',
    'Grand Total',
    'Amount Paid',
    'Outstanding',
    'Invoice Number',
  ];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...items.map((o) =>
      [
        o.orderNumber,
        o.createdAt ? new Date(o.createdAt).toISOString() : '',
        o.customer?.fullName || 'Guest',
        o.customer?.email || '',
        o.customer?.phone || '',
        o.channel,
        o.status,
        o.paymentStatus,
        o.subtotal,
        o.discountTotal,
        o.taxTotal,
        o.shippingTotal,
        o.grandTotal,
        o.amountPaid,
        o.outstandingAmount,
        o.invoice?.invoiceNumber || '',
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  await auditLogService.record({
    actorId: req.user?.id,
    action: 'ORDERS_EXPORTED',
    module: 'Orders',
    entityType: 'Order',
    description: `Exported ${items.length} orders to CSV`,
    metadata: { count: items.length, ids: req.query.ids || null },
  });

  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="hopkid-orders-${new Date().toISOString().slice(0, 10)}.csv"`
  );
  return res.status(200).send(lines.join('\n'));
});

const getOrder = asyncHandler(async (req, res) => {
  const data = await adminEcomService.getAdminOrderById(req.params.id);
  return apiResponse.success(res, { message: 'Order retrieved', data });
});

const getOrderInvoice = asyncHandler(async (req, res) => {
  const data = await adminEcomService.getOrCreateOrderInvoice(req.params.id);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'INVOICE_VIEWED',
    module: 'Orders',
    entityType: 'Invoice',
    entityId: data.invoice.id,
    description: `Generated/viewed invoice ${data.invoice.invoiceNumber} for order ${data.order.orderNumber}`,
  });
  return apiResponse.success(res, { message: 'Invoice retrieved', data });
});

const updateOrderStatus = asyncHandler(async (req, res) => {
  const before = await prisma.order.findUnique({
    where: { id: req.params.id },
    select: { id: true, orderNumber: true, status: true, paymentStatus: true, internalNotes: true },
  });
  const data = await adminEcomService.updateAdminOrderStatus(req.params.id, req.body, req.user.id);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'ORDER_STATUS_UPDATED',
    module: 'Orders',
    entityType: 'Order',
    entityId: data.id,
    description: `Updated order ${before?.orderNumber || data.id} status to ${data.status}`,
    beforeData: before,
    afterData: {
      id: data.id,
      orderNumber: data.orderNumber,
      status: data.status,
      paymentStatus: data.paymentStatus,
      internalNotes: data.internalNotes,
    },
    useDiff: true,
  });
  return apiResponse.success(res, { message: 'Order updated', data });
});

const listInventory = asyncHandler(async (req, res) => {
  const { items, meta } = await adminEcomService.inventoryService.getInventory(req.query);
  return apiResponse.success(res, { message: 'Inventory retrieved', data: items, meta });
});

const adjustInventory = asyncHandler(async (req, res) => {
  const data = await adminEcomService.inventoryService.adjustStock(req.body, req.user.id);
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'INVENTORY_ADJUSTED',
    module: 'Inventory',
    entityType: 'Inventory',
    entityId: req.body.variantId,
    description: `Adjusted stock for variant ${req.body.variantId} to ${req.body.newQuantity}`,
    afterData: { warehouseId: req.body.warehouseId, variantId: req.body.variantId, newQuantity: req.body.newQuantity, note: req.body.note },
  });
  return apiResponse.success(res, { message: 'Inventory adjusted', data });
});

const listMovements = asyncHandler(async (req, res) => {
  const { items, meta } = await adminEcomService.inventoryService.getMovements(req.query);
  return apiResponse.success(res, { message: 'Stock movements retrieved', data: items, meta });
});

const listCustomers = asyncHandler(async (req, res) => {
  const { page, limit, skip } = parsePagination(req.query);
  const search = req.query.search ? String(req.query.search) : null;
  const where = {
    deletedAt: null,
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    prisma.customer.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { orders: true } } },
    }),
    prisma.customer.count({ where }),
  ]);
  return apiResponse.success(res, {
    message: 'Customers retrieved',
    data: items,
    meta: buildPaginationMeta({ total, page, limit }),
  });
});

const getCustomer = asyncHandler(async (req, res) => {
  const data = await prisma.customer.findFirst({
    where: { id: req.params.id, deletedAt: null },
    include: { addresses: true, orders: { orderBy: { createdAt: 'desc' }, take: 20, include: { payments: true } } },
  });
  if (!data) throw new AppError('Customer not found', 404);
  return apiResponse.success(res, { message: 'Customer retrieved', data });
});

const listCoupons = asyncHandler(async (_req, res) => {
  const data = await prisma.offer.findMany({ orderBy: { createdAt: 'desc' } });
  return apiResponse.success(res, { message: 'Coupons retrieved', data });
});

const createCoupon = asyncHandler(async (req, res) => {
  const data = await prisma.offer.create({
    data: { ...req.body, code: req.body.code ? req.body.code.toUpperCase() : null },
  });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'COUPON_CREATED',
    module: 'Marketing',
    entityType: 'Offer',
    entityId: data.id,
    description: `Created coupon "${data.code || data.name}"`,
    afterData: data,
  });
  return apiResponse.created(res, { message: 'Coupon created', data });
});

const updateCoupon = asyncHandler(async (req, res) => {
  const before = await prisma.offer.findUnique({ where: { id: req.params.id } });
  const data = await prisma.offer.update({ where: { id: req.params.id }, data: req.body });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'COUPON_UPDATED',
    module: 'Marketing',
    entityType: 'Offer',
    entityId: data.id,
    description: `Updated coupon "${data.code || data.name}"`,
    beforeData: before,
    afterData: data,
    useDiff: true,
  });
  return apiResponse.success(res, { message: 'Coupon updated', data });
});

const listBanners = asyncHandler(async (_req, res) => {
  const data = await prisma.banner.findMany({ orderBy: [{ priority: 'desc' }, { createdAt: 'desc' }] });
  return apiResponse.success(res, { message: 'Banners retrieved', data });
});

const createBanner = asyncHandler(async (req, res) => {
  const data = await prisma.banner.create({ data: req.body });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'BANNER_CREATED',
    module: 'Marketing',
    entityType: 'Banner',
    entityId: data.id,
    description: `Created banner "${data.title}"`,
    afterData: data,
  });
  return apiResponse.created(res, { message: 'Banner created', data });
});

const updateBanner = asyncHandler(async (req, res) => {
  const before = await prisma.banner.findUnique({ where: { id: req.params.id } });
  const data = await prisma.banner.update({ where: { id: req.params.id }, data: req.body });
  await auditLogService.record({
    actorId: req.user?.id,
    action: 'BANNER_UPDATED',
    module: 'Marketing',
    entityType: 'Banner',
    entityId: data.id,
    description: `Updated banner "${data.title}"`,
    beforeData: before,
    afterData: data,
    useDiff: true,
  });
  return apiResponse.success(res, { message: 'Banner updated', data });
});

const listReviews = asyncHandler(async (req, res) => {
  const data = await prisma.review.findMany({
    where: req.query.status ? { status: req.query.status } : {},
    orderBy: { createdAt: 'desc' },
    include: { product: { select: { id: true, name: true } } },
  });
  return apiResponse.success(res, { message: 'Reviews retrieved', data });
});

const moderateReview = asyncHandler(async (req, res) => {
  const data = await prisma.review.update({
    where: { id: req.params.id },
    data: {
      ...(req.body.status ? { status: req.body.status } : {}),
      ...(typeof req.body.isFeatured === 'boolean' ? { isFeatured: req.body.isFeatured } : {}),
    },
  });
  return apiResponse.success(res, { message: 'Review updated', data });
});

const listReturns = asyncHandler(async (_req, res) => {
  const data = await prisma.returnRequest.findMany({
    orderBy: { createdAt: 'desc' },
    include: { order: { select: { orderNumber: true, grandTotal: true } } },
  });
  return apiResponse.success(res, { message: 'Return requests retrieved', data });
});

const updateReturn = asyncHandler(async (req, res) => {
  const data = await prisma.returnRequest.update({
    where: { id: req.params.id },
    data: {
      ...(req.body.status ? { status: req.body.status } : {}),
      ...(req.body.adminNotes !== undefined ? { adminNotes: req.body.adminNotes } : {}),
      ...(req.body.refundAmount !== undefined ? { refundAmount: req.body.refundAmount } : {}),
    },
  });
  return apiResponse.success(res, { message: 'Return request updated', data });
});

module.exports = {
  dashboard,
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
  listCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  listOrders,
  orderStats,
  exportOrders,
  getOrder,
  getOrderInvoice,
  updateOrderStatus,
  listInventory,
  adjustInventory,
  listMovements,
  listCustomers,
  getCustomer,
  listCoupons,
  createCoupon,
  updateCoupon,
  listBanners,
  createBanner,
  updateBanner,
  listReviews,
  moderateReview,
  listReturns,
  updateReturn,
};
