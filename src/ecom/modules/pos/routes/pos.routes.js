const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/pos.controller');
const validators = require('../validators/pos.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER, ROLES.POS_OPERATOR));

router.post('/sessions/open', validate(validators.openSessionSchema), controller.openSession);
router.post('/sessions/:id/close', validate(validators.closeSessionSchema), controller.closeSession);
router.post('/checkout', validate(validators.posCheckoutSchema), controller.checkout);
router.get('/sales', controller.listSales);

module.exports = router;
