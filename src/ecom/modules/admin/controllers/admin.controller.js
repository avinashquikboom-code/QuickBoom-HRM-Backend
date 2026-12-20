const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/admin.service');

const mePermissions = asyncHandler(async (req, res) => {
  return apiResponse.success(res, {
    message: 'Current user permissions',
    data: { role: req.user.role, permissions: req.user.permissions || [] },
  });
});

const listUsers = asyncHandler(async (req, res) => {
  const { items, stats, meta } = await service.listUsers(req.query);
  return apiResponse.success(res, {
    message: 'Users retrieved',
    data: items,
    meta: { ...meta, stats },
  });
});

const getUser = asyncHandler(async (req, res) => {
  const data = await service.getUser(req.params.id);
  return apiResponse.success(res, { message: 'User retrieved', data });
});

const createUser = asyncHandler(async (req, res) => {
  const data = await service.createUser(req.body, req.user);
  return apiResponse.created(res, { message: 'User created', data });
});

const updateUser = asyncHandler(async (req, res) => {
  const data = await service.updateUser(req.params.id, req.body, req.user);
  return apiResponse.success(res, { message: 'User updated', data });
});

const updateUserStatus = asyncHandler(async (req, res) => {
  const data = await service.setUserStatus(req.params.id, req.body.isActive, req.user);
  return apiResponse.success(res, { message: 'User status updated', data });
});

const revokeSessions = asyncHandler(async (req, res) => {
  await service.revokeSessions(req.params.id, req.user);
  return apiResponse.success(res, { message: 'Active sessions revoked' });
});

const resetPassword = asyncHandler(async (req, res) => {
  const data = await service.initiatePasswordReset(req.params.id, req.user);
  return apiResponse.success(res, { message: 'Password reset token generated', data });
});

const getUserActivity = asyncHandler(async (req, res) => {
  const data = await service.getUserActivity(req.params.id);
  return apiResponse.success(res, { message: 'User activity retrieved', data });
});

const listRoles = asyncHandler(async (_req, res) => {
  const data = await service.listRoles();
  return apiResponse.success(res, { message: 'Roles retrieved', data });
});

const getRole = asyncHandler(async (req, res) => {
  const data = await service.getRole(req.params.id);
  return apiResponse.success(res, { message: 'Role retrieved', data });
});

const createRole = asyncHandler(async (req, res) => {
  const data = await service.createRole(req.body, req.user);
  return apiResponse.created(res, { message: 'Role created', data });
});

const updateRole = asyncHandler(async (req, res) => {
  const data = await service.updateRole(req.params.id, req.body, req.user);
  return apiResponse.success(res, { message: 'Role updated', data });
});

const deleteRole = asyncHandler(async (req, res) => {
  await service.deleteRole(req.params.id, req.user);
  return apiResponse.success(res, { message: 'Role deleted' });
});

const getRolePermissions = asyncHandler(async (req, res) => {
  const data = await service.getRolePermissions(req.params.id);
  return apiResponse.success(res, { message: 'Role permissions retrieved', data });
});

const assignPermissions = asyncHandler(async (req, res) => {
  const data = await service.assignRolePermissions(req.params.id, req.body.permissionIds, req.user);
  return apiResponse.success(res, { message: 'Role permissions updated', data });
});

const listPermissions = asyncHandler(async (_req, res) => {
  const data = await service.listPermissions();
  return apiResponse.success(res, { message: 'Permissions retrieved', data });
});

module.exports = {
  mePermissions,
  listUsers,
  getUser,
  createUser,
  updateUser,
  updateUserStatus,
  revokeSessions,
  resetPassword,
  getUserActivity,
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  getRolePermissions,
  assignPermissions,
  listPermissions,
};
