const express = require('express');
const controller = require('../controllers/storefront.controller');
const bannersRoutes = require('../banners/routes/storefrontBanners.routes');

const router = express.Router();

router.use('/banners', bannersRoutes);
router.get('/home', controller.home);
router.get('/products', controller.listProducts);
router.get('/products/:idOrSlug', controller.getProduct);
router.get('/categories', controller.listCategories);
router.get('/categories/:idOrSlug', controller.getCategory);
router.get('/brands', controller.listBrands);
router.get('/brands/:idOrSlug', controller.getBrand);

module.exports = router;
