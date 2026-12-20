const express = require('express');
const Joi = require('joi');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const upload = require('../../../common/middleware/upload.middleware');
const controller = require('../controllers/profile.controller');

const updateProfileSchema = Joi.object({
  fullName: Joi.string().min(2).max(120).optional(),
  phone: Joi.string().min(8).max(20).allow('', null).optional(),
  department: Joi.string().max(80).allow('', null).optional(),
  designation: Joi.string().max(80).allow('', null).optional(),
  preferredLanguage: Joi.string().max(20).optional(),
  timeZone: Joi.string().max(60).optional(),
});

const changePasswordSchema = Joi.object({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(6).max(100).required(),
  revokeOtherSessions: Joi.boolean().default(false),
});

const notifPrefsSchema = Joi.object({
  emailNotifications: Joi.boolean().optional(),
  inAppNotifications: Joi.boolean().optional(),
  securityAlerts: Joi.boolean().optional(),
  orderNotifications: Joi.boolean().optional(),
  inventoryAlerts: Joi.boolean().optional(),
  marketingNotifications: Joi.boolean().optional(),
});

const router = express.Router();
router.use(authenticate);

router.get('/', controller.getMe);
router.patch('/profile', validate(updateProfileSchema), controller.updateProfile);
router.post('/avatar', upload.single('file'), controller.uploadAvatar);
router.patch('/password', validate(changePasswordSchema), controller.changePassword);
router.get('/activity', controller.getActivity);
router.get('/notifications/preferences', controller.getNotifPrefs);
router.patch('/notifications/preferences', validate(notifPrefsSchema), controller.updateNotifPrefs);
router.get('/sessions', controller.listSessions);
router.delete('/sessions/:id', controller.revokeSession);

module.exports = router;
