const AppError = require('../utils/appError');
const { ROLES } = require('../constants/roles');

const requireRoles = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required', 401));
  }
  if (req.user.role === ROLES.SUPER_ADMIN || allowedRoles.includes(req.user.role)) {
    return next();
  }
  return next(new AppError('Insufficient role permissions', 403));
};

const requirePermissions = (...requiredPermissions) => (req, _res, next) => {
  if (!req.user) {
    return next(new AppError('Authentication required', 401));
  }
  if (req.user.role === ROLES.SUPER_ADMIN) {
    return next();
  }
  const userPerms = new Set(req.user.permissions || []);
  const hasAll = requiredPermissions.every((perm) => userPerms.has(perm));
  if (!hasAll) {
    return next(new AppError('Insufficient permission scope', 403));
  }
  return next();
};

module.exports = {
  requireRoles,
  requirePermissions,
};
