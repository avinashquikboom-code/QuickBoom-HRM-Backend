const express = require('express');
const { requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const controller = require('../controllers/adjustments.controller');
const validators = require('../validators/inventory.validator');

const router = express.Router();

router.get('/', requirePermissions('inventory.view'), controller.listAdjustments);
router.post('/', requirePermissions('inventory.adjust'), validate(validators.adminAdjustmentSchema), controller.createAdjustment);
router.get('/:id', requirePermissions('inventory.view'), controller.getAdjustment);

module.exports = router;
