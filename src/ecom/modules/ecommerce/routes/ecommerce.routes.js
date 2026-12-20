const express = require('express');
const controller = require('../controllers/ecommerce.controller');

const router = express.Router();

router.get('/home', controller.home);
router.get('/products', controller.listStorefrontProducts);
router.get('/products/:idOrSlug', controller.getStorefrontProduct);

module.exports = router;
