const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const { getCatalogVersion } = require('../../../common/cache/catalogCache');
const storefrontService = require('../services/storefront.service');

const setCatalogHeaders = (res) => {
  res.setHeader('X-Catalog-Version', String(getCatalogVersion()));
  res.setHeader('Cache-Control', 'public, max-age=15, stale-while-revalidate=30');
};

const home = asyncHandler(async (req, res) => {
  const data = await storefrontService.getStorefrontHome(req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront home retrieved', data });
});

const listProducts = asyncHandler(async (req, res) => {
  const { items, meta } = await storefrontService.listStorefrontProducts(req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront products retrieved', data: items, meta });
});

const getProduct = asyncHandler(async (req, res) => {
  const data = await storefrontService.getStorefrontProduct(req.params.idOrSlug, req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront product retrieved', data });
});

const listCategories = asyncHandler(async (req, res) => {
  const data = await storefrontService.listStorefrontCategories(req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront categories retrieved', data });
});

const getCategory = asyncHandler(async (req, res) => {
  const data = await storefrontService.getStorefrontCategoryDetail(req.params.idOrSlug, req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront category retrieved', data });
});

const listBrands = asyncHandler(async (req, res) => {
  const data = await storefrontService.listStorefrontBrands(req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront brands retrieved', data });
});

const getBrand = asyncHandler(async (req, res) => {
  const data = await storefrontService.getStorefrontBrandDetail(req.params.idOrSlug, req.query);
  setCatalogHeaders(res);
  return apiResponse.success(res, { message: 'Storefront brand retrieved', data });
});

module.exports = {
  home,
  listProducts,
  getProduct,
  listCategories,
  getCategory,
  listBrands,
  getBrand,
};
