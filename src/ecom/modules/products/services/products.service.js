const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const productsRepo = require('../repositories/products.repository');

const listProducts = async (query) => {
  const { page, limit, skip, cursor, sortBy, sortOrder } = parsePagination(query);
  const { items, total } = await productsRepo.listProducts({
    skip,
    limit,
    cursor,
    search: query.search,
    categoryId: query.categoryId,
    brandId: query.brandId,
    status: query.status,
    minPrice: query.minPrice,
    maxPrice: query.maxPrice,
    sortBy,
    sortOrder,
  });

  const nextCursor = items.length === limit ? items[items.length - 1].id : null;
  return {
    items,
    meta: buildPaginationMeta({ total, page, limit, nextCursor }),
  };
};

const getProduct = async (idOrSlug) => {
  const product = await productsRepo.findProductByIdOrSlug(idOrSlug);
  if (!product) throw new AppError('Product not found', 404);
  return product;
};

const createProduct = (payload) => productsRepo.createProductWithVariants(payload);

const updateProduct = async (id, payload) => {
  await getProduct(id);
  return productsRepo.updateProduct(id, payload);
};

const deleteProduct = async (id) => {
  await getProduct(id);
  await productsRepo.softDeleteProduct(id);
};

module.exports = {
  listProducts,
  getProduct,
  createProduct,
  updateProduct,
  deleteProduct,
};
