const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/admin.products.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listAdminProducts(req.query);
  return apiResponse.success(res, { message: 'Products retrieved', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getStats();
  return apiResponse.success(res, { message: 'Product statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getAdminProduct(req.params.id);
  return apiResponse.success(res, { message: 'Product retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createAdminProduct(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Product created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateAdminProduct(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Product updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await service.updateProductStatus(req.params.id, req.body.status, req.user?.id);
  return apiResponse.success(res, { message: 'Product status updated', data });
});

const remove = asyncHandler(async (req, res) => {
  const data = await service.updateProductStatus(req.params.id, 'ARCHIVED', req.user?.id);
  return apiResponse.success(res, { message: 'Product archived', data });
});

const duplicate = asyncHandler(async (req, res) => {
  const data = await service.duplicateProduct(req.params.id, req.user?.id);
  return apiResponse.created(res, { message: 'Product duplicated', data });
});

const bulkArchive = asyncHandler(async (req, res) => {
  const data = await service.bulkArchive(req.body.ids || [], req.user?.id);
  return apiResponse.success(res, { message: 'Products archived', data });
});

const bulkUpdate = asyncHandler(async (req, res) => {
  const data = await service.bulkUpdate(req.body.ids || [], req.body.data || {}, req.user?.id);
  return apiResponse.success(res, { message: 'Products updated', data });
});

const exportCsv = asyncHandler(async (req, res) => {
  const { items } = await service.listAdminProducts({ ...req.query, page: 1, limit: 2000 });
  const escapeCsv = (val) => {
    if (val === null || val === undefined) return '""';
    let s = String(val).replace(/"/g, '""');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s}"`;
  };
  const headers = ['ID', 'Name', 'Primary SKU', 'Barcode', 'Category', 'Brand', 'Price', 'MRP', 'Variants', 'Stock', 'Status'];
  const lines = [
    headers.map(escapeCsv).join(','),
    ...items.map((p) =>
      [
        p.id,
        p.name,
        p.primarySku,
        p.primaryBarcode,
        p.category?.name || '',
        p.brand?.name || '',
        p.basePrice,
        p.mrp,
        p.variantCount,
        p.totalStock,
        p.status,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="hopkid-products-${new Date().toISOString().slice(0, 10)}.csv"`);
  return res.status(200).send(lines.join('\n'));
});

const listImages = asyncHandler(async (req, res) => {
  const data = await service.listProductImages(req.params.id);
  return apiResponse.success(res, { message: 'Product images retrieved', data });
});

const uploadImage = asyncHandler(async (req, res) => {
  const data = await service.uploadProductImage(req.params.id, req.file, req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Product image uploaded', data });
});

const updateImage = asyncHandler(async (req, res) => {
  const data = await service.replaceOrUpdateProductImage(req.params.id, req.params.imageId, req.file, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Product image updated', data });
});

const setPrimaryImage = asyncHandler(async (req, res) => {
  const data = await service.setPrimaryProductImage(req.params.id, req.params.imageId, req.user?.id);
  return apiResponse.success(res, { message: 'Primary product image updated', data });
});

const deleteImage = asyncHandler(async (req, res) => {
  await service.deleteProductImage(req.params.id, req.params.imageId, req.user?.id);
  return apiResponse.success(res, { message: 'Product image deleted' });
});

const reorderImages = asyncHandler(async (req, res) => {
  await service.reorderProductImages(req.params.id, req.body.imageIds || [], req.user?.id);
  return apiResponse.success(res, { message: 'Product images reordered' });
});

const lookupBarcode = asyncHandler(async (req, res) => {
  const data = await service.lookupBarcode(req.params.barcode);
  return apiResponse.success(res, { message: 'Barcode resolved', data });
});

const assignBarcode = asyncHandler(async (req, res) => {
  const data = await service.assignBarcode(req.params.id, req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Barcode assigned', data });
});

module.exports = {
  list,
  stats,
  detail,
  create,
  update,
  updateStatus,
  remove,
  duplicate,
  bulkArchive,
  bulkUpdate,
  exportCsv,
  listImages,
  uploadImage,
  updateImage,
  setPrimaryImage,
  deleteImage,
  reorderImages,
  lookupBarcode,
  assignBarcode,
};
