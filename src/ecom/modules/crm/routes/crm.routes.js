const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const controller = require('../controllers/crm.controller');

const router = express.Router();
router.use(authenticate);
router.get('/status', controller.getStatus);

module.exports = router;
