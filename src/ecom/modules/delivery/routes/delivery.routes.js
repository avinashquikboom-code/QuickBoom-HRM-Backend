const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/delivery.controller');
const validators = require('../validators/delivery.validator');

const router = express.Router();
router.use(authenticate);

router.post('/assign', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.assignDeliverySchema), controller.assign);
router.get('/assigned', requireRoles(ROLES.DELIVERY_AGENT, ROLES.ADMIN, ROLES.STORE_MANAGER), controller.listAssigned);
router.patch('/:id/status', requireRoles(ROLES.DELIVERY_AGENT, ROLES.ADMIN, ROLES.STORE_MANAGER), validate(validators.updateDeliveryStatusSchema), controller.updateStatus);
router.post('/:id/location', requireRoles(ROLES.DELIVERY_AGENT), validate(validators.locationSchema), controller.recordLocation);

module.exports = router;
