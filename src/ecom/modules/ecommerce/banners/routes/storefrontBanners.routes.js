const express = require('express');
const controller = require('../controllers/banners.controller');

const router = express.Router();

router.get('/', controller.storefrontList);

module.exports = router;
