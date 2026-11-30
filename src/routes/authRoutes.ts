import { Router } from 'express';
import {
  login,
  register,
  registerFcmToken,
  unregisterFcmToken,
  employeeLogin,
  hrLogin,
  superAdminLogin,
  refreshToken,
  logout,
  logoutAll
} from '../controllers/authController';
import { authMiddleware, AuthenticatedRequest } from '../middlewares/authMiddleware';
import { verifyTokenIgnoreExpiration } from '../utils/jwt';
import { roleMiddleware } from '../middlewares/roleMiddleware';

const router = Router();

// Unified login route (for backward compatibility)
/**
 * @swagger
 * /api/auth/login:
 *   post:
 *     summary: Authenticate user and return JWT token (Unified login)
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: Login successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 token:
 *                   type: string
 *                 currentLoginLocation:
 *                   type: string
 *                 user:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         description: Invalid credentials or inactive account
 *       403:
 *         description: Office or branch not allotted for employee
 *       500:
 *         description: Server error
 */
router.post('/login', login);

// Role-specific login routes
/**
 * @swagger
 * /api/auth/employee/login:
 *   post:
 *     summary: Authenticate Employee user and return JWT token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: Employee login successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 token:
 *                   type: string
 *                 currentLoginLocation:
 *                   type: string
 *                 user:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         description: Invalid credentials or inactive account
 *       403:
 *         description: Restricted to EMPLOYEE role only, or office not allotted
 *       500:
 *         description: Server error
 */
router.post('/employee/login', employeeLogin);

/**
 * @swagger
 * /api/auth/hr/login:
 *   post:
 *     summary: Authenticate HR/Admin user and return JWT token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: HR/Admin login successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 token:
 *                   type: string
 *                 currentLoginLocation:
 *                   type: string
 *                 user:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         description: Invalid credentials or inactive account
 *       403:
 *         description: Restricted to HR/PLATFORM_ADMIN roles only
 *       500:
 *         description: Server error
 */
router.post('/hr/login', hrLogin);

/**
 * @swagger
 * /api/auth/super-admin/login:
 *   post:
 *     summary: Authenticate Super Admin user and return JWT token
 *     tags: [Authentication]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/LoginRequest'
 *     responses:
 *       200:
 *         description: Super Admin login successful
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 token:
 *                   type: string
 *                 currentLoginLocation:
 *                   type: string
 *                 user:
 *                   $ref: '#/components/schemas/User'
 *       401:
 *         description: Invalid credentials or inactive account
 *       403:
 *         description: Restricted to SUPER_ADMIN/ADMIN roles only
 *       500:
 *         description: Server error
 */
router.post('/super-admin/login', superAdminLogin);



/**
 * @swagger
 * /api/auth/register:
 *   post:
 *     summary: Register a new user (HR and Employee only)
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             $ref: '#/components/schemas/RegisterRequest'
 *     responses:
 *       201:
 *         description: User registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       400:
 *         description: Bad request
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       401:
 *         description: Unauthorized
 *       403:
 *         description: Forbidden - Insufficient permissions
 *       500:
 *         description: Server error
 */
// Registration route restricted to HR and EMPLOYEE roles only
router.post(
  '/register',
  authMiddleware,
  roleMiddleware(['HR', 'EMPLOYEE']),
  register
);

/**
 * @swagger
 * /api/auth/fcm-token:
 *   post:
 *     summary: Register FCM token for push notifications
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - token
 *             properties:
 *               token:
 *                 type: string
 *                 description: FCM token from Firebase
 *     responses:
 *       200:
 *         description: FCM token registered successfully
 *         content:
 *           application/json:
 *             schema:
 *               $ref: '#/components/schemas/ApiResponse'
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.post('/fcm-token', authMiddleware, registerFcmToken);
router.delete('/fcm-token', authMiddleware, unregisterFcmToken);

/**
 * @swagger
 * /api/auth/refresh:
 *   post:
 *     summary: Refresh authentication token
 *     tags: [Authentication]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Token refreshed successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success:
 *                   type: boolean
 *                 token:
 *                   type: string
 *                 user:
 *                   type: object
 *       401:
 *         description: Unauthorized
 *       500:
 *         description: Server error
 */
router.post('/refresh', refreshToken);
// Sign-out must still revoke the session when the access token has already expired,
// so accept any correctly signed token here (expiry ignored) instead of authMiddleware.
const identifySigningOutUser = (req: AuthenticatedRequest, _res: unknown, next: () => void) => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      req.user = verifyTokenIgnoreExpiration(header.slice(7));
    } catch {
      // Unsigned or malformed token: only a refreshToken in the body can revoke anything.
    }
  }
  next();
};
router.post('/logout', identifySigningOutUser, logout);
router.post('/logout-all', authMiddleware, logoutAll);

export default router;
