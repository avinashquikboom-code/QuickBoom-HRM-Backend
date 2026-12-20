const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/products.controller');
const validators = require('../validators/products.validator');

const router = express.Router();

/**
 * @swagger
 * /products:
 *   get:
 *     summary: List paginated products (supports search, categoryId, brandId, cursor)
 *     tags: [Products]
 */
router.get('/', controller.list);
router.get('/:idOrSlug', controller.getOne);

router.post(
  '/',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(validators.createProductSchema),
  controller.create
);

router.patch(
  '/:id',
  authenticate,
  requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER),
  validate(validators.updateProductSchema),
  controller.update
);

router.delete('/:id', authenticate, requireRoles(ROLES.ADMIN), controller.remove);

module.exports = router;
