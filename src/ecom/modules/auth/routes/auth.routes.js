const express = require('express');
const validate = require('../../../common/middleware/validation.middleware');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const controller = require('../controllers/auth.controller');
const validators = require('../validators/auth.validator');

const router = express.Router();

/**
 * @swagger
 * /auth/register:
 *   post:
 *     summary: Register a new customer account
 *     tags: [Auth]
 */
router.post('/register', validate(validators.registerSchema), controller.register);

/**
 * @swagger
 * /auth/login:
 *   post:
 *     summary: Authenticate user and issue JWT + Refresh token
 *     tags: [Auth]
 */
router.post('/login', validate(validators.loginSchema), controller.login);

/**
 * @swagger
 * /auth/refresh:
 *   post:
 *     summary: Rotate refresh token and issue new access token
 *     tags: [Auth]
 */
router.post('/refresh', validate(validators.refreshSchema), controller.refresh);
router.post('/logout', controller.logout);
router.post('/forgot-password', validate(validators.forgotPasswordSchema), controller.forgotPassword);
router.post('/reset-password', validate(validators.resetPasswordSchema), controller.resetPassword);

router.get('/me', authenticate, controller.me);
router.get('/sessions', authenticate, controller.sessions);
router.delete('/sessions/:sessionId', authenticate, controller.revokeSession);

module.exports = router;
