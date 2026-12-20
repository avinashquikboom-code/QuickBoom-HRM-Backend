const express = require('express');
const Joi = require('joi');
const { authenticate } = require('../../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../../common/middleware/permission.middleware');
const validate = require('../../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../../common/constants/roles');
const controller = require('../controllers/templates.controller');

const templateSchema = Joi.object({
  name: Joi.string().trim().min(2).max(160).required(),
  category: Joi.string().max(80).default('PROMOTIONAL'),
  channel: Joi.string().valid('EMAIL', 'PUSH', 'BOTH').default('EMAIL'),
  subject: Joi.string().max(255).allow('', null).optional(),
  title: Joi.string().max(255).allow('', null).optional(),
  body: Joi.string().min(1).required(),
  isActive: Joi.boolean().default(true),
});

const updateTemplateSchema = templateSchema.fork(['name', 'body'], (s) => s.optional());

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER));

router.get('/', requirePermissions('marketing.view'), controller.list);
router.post('/', requirePermissions('marketing.manage'), validate(templateSchema), controller.create);
router.get('/:id', requirePermissions('marketing.view'), controller.detail);
router.put('/:id', requirePermissions('marketing.manage'), validate(updateTemplateSchema), controller.update);
router.delete('/:id', requirePermissions('marketing.manage'), controller.remove);
router.post('/:id/preview', requirePermissions('marketing.view'), controller.preview);

module.exports = router;
