const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const controller = require('../controllers/ecommerce.controller');
const validators = require('../validators/ecommerce.validator');

const router = express.Router();
router.use(authenticate);

router.get('/', controller.getCart);
router.post('/merge', validate(validators.mergeCartSchema), controller.mergeCart);
router.delete('/', controller.clearCart);
router.post('/items', validate(validators.addCartItemSchema), controller.addCartItem);
router.patch('/items/:itemId', validate(validators.updateCartItemSchema), controller.updateCartItem);
router.delete('/items/:itemId', controller.removeCartItem);

module.exports = router;
