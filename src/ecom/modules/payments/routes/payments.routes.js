const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const controller = require('../controllers/payments.controller');
const validators = require('../validators/payments.validator');

const router = express.Router();
router.use(authenticate);

router.post('/confirm', validate(validators.confirmPaymentSchema), controller.confirm);
router.get('/order/:orderId', controller.listForOrder);

module.exports = router;
