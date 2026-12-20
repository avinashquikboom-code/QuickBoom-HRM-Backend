const express = require('express');
const controller = require('../controllers/campaigns.controller');

const router = express.Router();

router.get('/active', controller.activePublic);

module.exports = router;
