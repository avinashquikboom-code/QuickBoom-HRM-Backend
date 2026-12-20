const express = require('express');
const Joi = require('joi');
const { authenticate } = require('../../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../../common/middleware/permission.middleware');
const validate = require('../../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../../common/constants/roles');
const controller = require('../controllers/notifications.controller');

const channelSchema = Joi.object({
  channel: Joi.string().valid('EMAIL', 'PUSH', 'BOTH').required(),
  subject: Joi.string().max(255).allow('', null).optional(),
  title: Joi.string().max(255).allow('', null).optional(),
  body: Joi.string().min(1).required(),
  htmlBody: Joi.string().allow('', null).optional(),
  imageUrl: Joi.string().max(1000).allow('', null).optional(),
  deepLink: Joi.string().max(500).allow('', null).optional(),
  clickAction: Joi.string().max(500).allow('', null).optional(),
  customData: Joi.object().default({}),
  templateId: Joi.string().uuid().allow('', null).optional(),
});

const createNotificationSchema = Joi.object({
  name: Joi.string().trim().min(2).max(160).required(),
  description: Joi.string().max(1000).allow('', null).optional(),
  notificationType: Joi.string().max(80).default('PROMOTIONAL'),
  channelType: Joi.string().valid('EMAIL', 'PUSH', 'BOTH').default('EMAIL'),
  audienceType: Joi.string().max(80).default('ALL_ELIGIBLE'),
  audienceConditions: Joi.object().default({}),
  scheduledAt: Joi.date().iso().allow('', null).optional(),
  timezone: Joi.string().max(80).default('Asia/Kolkata'),
  idempotencyKey: Joi.string().max(120).optional(),
  channels: Joi.array().items(channelSchema).min(1).required(),
});

const updateNotificationSchema = createNotificationSchema.fork(['name', 'channels'], (s) => s.optional());

const scheduleSchema = Joi.object({
  scheduledAt: Joi.date().iso().required(),
  timezone: Joi.string().max(80).optional(),
});

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN, ROLES.STORE_MANAGER));

router.get('/stats', requirePermissions('marketing.view'), controller.stats);
router.get('/export', requirePermissions('marketing.view'), controller.exportCsv);
router.get('/', requirePermissions('marketing.view'), controller.list);
router.post('/', requirePermissions('marketing.manage'), validate(createNotificationSchema), controller.create);
router.get('/:id', requirePermissions('marketing.view'), controller.detail);
router.put('/:id', requirePermissions('marketing.manage'), validate(updateNotificationSchema), controller.update);
router.post('/:id/send', requirePermissions('marketing.manage'), controller.sendNow);
router.post('/:id/schedule', requirePermissions('marketing.manage'), validate(scheduleSchema), controller.schedule);
router.patch('/:id/cancel', requirePermissions('marketing.manage'), controller.cancel);
router.post('/:id/duplicate', requirePermissions('marketing.manage'), controller.duplicate);
router.get('/:id/recipients', requirePermissions('marketing.view'), controller.recipients);
router.get('/:id/delivery-logs', requirePermissions('marketing.view'), controller.deliveryLogs);
router.get('/:id/analytics', requirePermissions('marketing.view'), controller.analytics);

module.exports = router;
