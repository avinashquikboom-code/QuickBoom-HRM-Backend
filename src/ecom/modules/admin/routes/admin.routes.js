const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const validate = require('../../../common/middleware/validation.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/admin.controller');
const validators = require('../validators/admin.validator');
const profileRoutes = require('./profile.routes');

const usersRouter = express.Router();
usersRouter.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));
usersRouter.get('/', controller.listUsers);
usersRouter.get('/:id', controller.getUser);
usersRouter.post('/', validate(validators.createUserSchema), controller.createUser);
usersRouter.patch('/:id', validate(validators.updateUserSchema), controller.updateUser);
usersRouter.patch('/:id/status', validate(validators.userStatusSchema), controller.updateUserStatus);
usersRouter.post('/:id/revoke-sessions', controller.revokeSessions);
usersRouter.post('/:id/reset-password', controller.resetPassword);
usersRouter.get('/:id/activity', controller.getUserActivity);

const rolesRouter = express.Router();
rolesRouter.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));
rolesRouter.get('/', controller.listRoles);
rolesRouter.post('/', validate(validators.createRoleSchema), controller.createRole);
rolesRouter.get('/:id', controller.getRole);
rolesRouter.patch('/:id', validate(validators.updateRoleSchema), controller.updateRole);
rolesRouter.delete('/:id', controller.deleteRole);
rolesRouter.get('/:id/permissions', controller.getRolePermissions);
rolesRouter.put(
  '/:id/permissions',
  requirePermissions('permissions.manage'),
  validate(validators.assignPermissionsSchema),
  controller.assignPermissions
);

const permissionsRouter = express.Router();
permissionsRouter.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.SUPER_ADMIN));
permissionsRouter.get('/', controller.listPermissions);

const adminRouter = express.Router();
adminRouter.use('/users', usersRouter);
adminRouter.use('/roles', rolesRouter);
adminRouter.use('/permissions', permissionsRouter);

const ecommerceRbacRouter = express.Router();
ecommerceRbacRouter.use('/me', profileRoutes);
ecommerceRbacRouter.get('/me/permissions', authenticate, controller.mePermissions);
ecommerceRbacRouter.use('/users', usersRouter);
ecommerceRbacRouter.use('/roles', rolesRouter);
ecommerceRbacRouter.use('/permissions', permissionsRouter);

module.exports = {
  adminRouter,
  ecommerceRbacRouter,
  usersRouter,
  rolesRouter,
  permissionsRouter,
};
