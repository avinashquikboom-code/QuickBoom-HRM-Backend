const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/notifications.controller');
const validators = require('../validators/notifications.validator');

const router = express.Router();
router.use(authenticate);

router.get('/', controller.list);
router.patch('/:id/read', controller.markRead);
router.post('/send', requireRoles(ROLES.ADMIN), validate(validators.sendNotificationSchema), controller.send);

module.exports = router;
