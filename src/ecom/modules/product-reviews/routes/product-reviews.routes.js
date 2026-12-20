const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/product-reviews.controller');
const validators = require('../validators/product-reviews.validator');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.CUSTOMER_SUPPORT));

router.get('/', requirePermissions('reviews.view'), controller.list);
router.get('/stats', requirePermissions('reviews.view'), controller.stats);
router.get('/:id', requirePermissions('reviews.view'), controller.detail);
router.get('/:id/history', requirePermissions('reviews.view'), controller.history);
router.patch('/:id/status', requirePermissions('reviews.moderate'), validate(validators.updateReviewStatusSchema), controller.updateStatus);
router.post('/:id/approve', requirePermissions('reviews.moderate'), validate(validators.moderateActionSchema), controller.approve);
router.post('/:id/reject', requirePermissions('reviews.moderate'), validate(validators.moderateActionSchema), controller.reject);
router.post('/:id/flag', requirePermissions('reviews.moderate'), validate(validators.moderateActionSchema), controller.flag);

module.exports = router;
