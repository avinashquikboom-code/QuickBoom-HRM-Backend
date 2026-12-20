const productsRoutes = require('./routes/products.routes');
const adminProductsRoutes = require('./routes/admin.products.routes');
const categoriesRoutes = require('./routes/categories.routes');
const brandsRoutes = require('./routes/brands.routes');
const barcodesRoutes = require('./routes/barcodes.routes');
const productsService = require('./services/products.service');
const productsConstants = require('./constants/products.constants');
const { prisma } = require('../../common/config/database');
const { invalidateCatalogOnWrite } = require('../../common/cache/catalogCache');

const listActiveCategories = (take = 20) =>
  prisma.category.findMany({ where: { isActive: true, deletedAt: null }, orderBy: { name: 'asc' }, take });

const findActiveVariantsByIds = (ids) =>
  prisma.productVariant.findMany({
    where: { id: { in: ids }, deletedAt: null, isActive: true },
    include: { product: true },
  });

const registerRoutes = (apiRouter) => {
  apiRouter.use('/products', productsRoutes);
  apiRouter.use('/admin/products', invalidateCatalogOnWrite, adminProductsRoutes);
  apiRouter.use('/categories', categoriesRoutes);
  apiRouter.use('/brands', brandsRoutes);
  apiRouter.use('/barcodes', barcodesRoutes);
};

module.exports = {
  registerRoutes,
  router: productsRoutes,
  services: {
    ...productsService,
    listActiveCategories,
    findActiveVariantsByIds,
  },
  constants: productsConstants,
};
