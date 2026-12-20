const config = require('./config/environment');
const { prisma, pool, checkDatabaseHealth } = require('./config/database');
const { initializeFirebase, getMessaging } = require('./config/firebase');
const roles = require('./constants/roles');
const statuses = require('./constants/statuses');
const authMiddleware = require('./middleware/auth.middleware');
const permissionMiddleware = require('./middleware/permission.middleware');
const validationMiddleware = require('./middleware/validation.middleware');
const errorMiddleware = require('./middleware/error.middleware');
const uploadMiddleware = require('./middleware/upload.middleware');
const storageService = require('./services/storageService');
const notificationService = require('./services/notificationService');
const apiResponse = require('./utils/apiResponse');
const AppError = require('./utils/appError');
const asyncHandler = require('./utils/asyncHandler');
const logger = require('./utils/logger');
const pagination = require('./utils/pagination');

module.exports = {
  config,
  prisma,
  pool,
  checkDatabaseHealth,
  initializeFirebase,
  getMessaging,
  roles,
  statuses,
  ...authMiddleware,
  ...permissionMiddleware,
  validate: validationMiddleware,
  ...errorMiddleware,
  upload: uploadMiddleware,
  storageService,
  notificationService,
  apiResponse,
  AppError,
  asyncHandler,
  logger,
  pagination,
};
