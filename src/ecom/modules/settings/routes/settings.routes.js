const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/settings.controller');
const validators = require('../validators/settings.validator');

const router = express.Router();

router.get('/public', controller.getPublic);
router.put('/:key', authenticate, requireRoles(ROLES.ADMIN), validate(validators.upsertSettingSchema), controller.upsert);

module.exports = router;
