const express = require('express');
const { requirePermissions } = require('../../../common/middleware/permission.middleware');
const controller = require('../controllers/movements.controller');

const router = express.Router();

router.get('/', requirePermissions('inventory.view'), controller.listMovements);
router.get('/export', requirePermissions('inventory.view'), controller.exportMovements);
router.get('/:id', requirePermissions('inventory.view'), controller.getMovement);

module.exports = router;
