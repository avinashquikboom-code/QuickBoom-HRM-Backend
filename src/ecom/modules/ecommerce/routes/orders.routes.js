const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/ecommerce.controller');
const validators = require('../validators/ecommerce.validator');

const router = express.Router();
router.use(authenticate);

router.get('/', controller.listOrders);
router.get('/:id', controller.getOrder);
router.post('/', validate(validators.createOrderSchema), controller.createOrder);
router.post('/:id/cancel', controller.cancelOrder);
router.patch(
  '/:id/status',
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(validators.updateOrderStatusSchema),
  controller.updateOrderStatus
);

module.exports = router;
