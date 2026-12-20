const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/customers.controller');
const validators = require('../validators/customers.validator');

const router = express.Router();
router.use(authenticate);

router.get('/', requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER, ROLES.POS_OPERATOR), controller.list);
router.get('/profile', controller.getMyProfile);
router.patch('/profile', validate(validators.updateMyProfileSchema), controller.updateMyProfile);
router.get('/me/loyalty', controller.getMyLoyalty);
router.get('/me/addresses', controller.listAddresses);
router.post('/me/addresses', validate(validators.addressSchema), controller.createAddress);
router.patch('/me/addresses/:addressId', validate(validators.updateAddressSchema), controller.updateAddress);
router.patch('/me/addresses/:addressId/default', controller.setDefaultAddress);
router.delete('/me/addresses/:addressId', controller.deleteAddress);

module.exports = router;
