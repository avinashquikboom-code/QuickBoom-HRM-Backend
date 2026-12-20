const express = require('express');
const { requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const controller = require('../controllers/transfers.controller');
const validators = require('../validators/inventory.validator');

const router = express.Router();

router.get('/', requirePermissions('inventory.view'), controller.listTransfers);
router.post('/', requirePermissions('inventory.manage'), validate(validators.createTransferSchema), controller.createTransfer);
router.get('/:id', requirePermissions('inventory.view'), controller.getTransfer);
router.patch('/:id/submit', requirePermissions('inventory.manage'), controller.submitTransfer);
router.patch('/:id/receive', requirePermissions('inventory.manage'), validate(validators.receiveTransferSchema), controller.receiveTransfer);
router.patch('/:id/cancel', requirePermissions('inventory.manage'), controller.cancelTransfer);

module.exports = router;
