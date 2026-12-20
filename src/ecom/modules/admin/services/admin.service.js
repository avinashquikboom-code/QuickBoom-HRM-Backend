const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const repo = require('../repositories/admin.repository');

const hashToken = (t) => crypto.createHash('sha256').update(t).digest('hex');

const listUsers = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const { items, total, stats } = await repo.listAdminUsers({
    skip,
    limit,
    search: query.search ? String(query.search) : undefined,
    roleCode: query.roleCode ? String(query.roleCode) : undefined,
    isActive: query.isActive !== undefined && query.isActive !== '' ? query.isActive === 'true' : undefined,
  });
  return { items, stats, meta: buildPaginationMeta({ total, page, limit }) };
};

const getUser = async (id) => {
  const user = await repo.findUserById(id);
  if (!user) throw new AppError('User not found', 404);
  const activity = await repo.listUserActivity(id);
  return {
    ...user,
    effectivePermissions: user.role.permissions.map((rp) => rp.permission.code),
    activity,
  };
};

const createUser = async (payload, actor) => {
  const existing = await repo.findUserByEmail(payload.email);
  if (existing) throw new AppError('A user with this email already exists', 409);

  const role = await repo.findRoleByCode(payload.roleCode);
  if (!role || !role.isActive) throw new AppError(`Invalid or inactive role: ${payload.roleCode}`, 400);
  if (role.code === 'CUSTOMER') throw new AppError('Cannot create Customer account in Admin Users module', 400);
  if (role.code === 'SUPER_ADMIN' && actor?.role !== 'SUPER_ADMIN') {
    throw new AppError('Only Super Admin can assign the SUPER_ADMIN role', 403);
  }

  const rawPassword = payload.password || crypto.randomBytes(16).toString('hex');
  const passwordHash = await bcrypt.hash(rawPassword, 10);

  const created = await repo.createUser({
    email: payload.email.toLowerCase(),
    phone: payload.phone || null,
    fullName: payload.fullName,
    department: payload.department || null,
    avatarUrl: payload.avatarUrl || null,
    isActive: payload.isActive !== false,
    passwordHash,
    roleId: role.id,
  });

  let invitationToken = null;
  if (!payload.password) {
    invitationToken = crypto.randomBytes(24).toString('hex');
    await repo.createResetToken({
      userId: created.id,
      tokenHash: hashToken(invitationToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });
  }

  await repo.writeAuditLog({
    actorId: actor?.id,
    targetUserId: created.id,
    action: 'USER_CREATED',
    metadata: { email: created.email, roleCode: role.code },
  });

  return { user: created, ...(invitationToken ? { invitationToken } : {}) };
};

const updateUser = async (id, payload, actor) => {
  const target = await repo.findUserById(id);
  if (!target) throw new AppError('User not found', 404);

  if (target.role.code === 'SUPER_ADMIN' && actor?.role !== 'SUPER_ADMIN') {
    throw new AppError('Only Super Admin can modify a Super Admin account', 403);
  }

  const data = {};
  if (payload.fullName !== undefined) data.fullName = payload.fullName;
  if (payload.phone !== undefined) data.phone = payload.phone || null;
  if (payload.department !== undefined) data.department = payload.department || null;
  if (payload.avatarUrl !== undefined) data.avatarUrl = payload.avatarUrl || null;
  if (payload.isActive !== undefined) data.isActive = payload.isActive;

  let newRoleCode = null;
  if (payload.roleCode && payload.roleCode !== target.role.code) {
    if (actor?.id === target.id) {
      throw new AppError('You cannot modify your own role', 403);
    }
    const role = await repo.findRoleByCode(payload.roleCode);
    if (!role || !role.isActive) throw new AppError(`Invalid or inactive role: ${payload.roleCode}`, 400);
    if (role.code === 'SUPER_ADMIN' && actor?.role !== 'SUPER_ADMIN') {
      throw new AppError('Only Super Admin can assign the SUPER_ADMIN role', 403);
    }
    if (target.role.code === 'SUPER_ADMIN') {
      const remaining = await repo.countActiveSuperAdmins(target.id);
      if (remaining < 1) throw new AppError('Cannot demote the last active Super Admin', 400);
    }
    data.roleId = role.id;
    newRoleCode = role.code;
  }

  const updated = await repo.updateUser(id, data);
  await repo.writeAuditLog({
    actorId: actor?.id,
    targetUserId: id,
    action: newRoleCode ? 'ROLE_CHANGED' : 'USER_UPDATED',
    metadata: { ...(newRoleCode ? { from: target.role.code, to: newRoleCode } : {}), fields: Object.keys(data) },
  });

  return updated;
};

const setUserStatus = async (id, isActive, actor) => {
  const target = await repo.findUserById(id);
  if (!target) throw new AppError('User not found', 404);
  if (actor?.id === id && !isActive) {
    throw new AppError('You cannot deactivate your own account', 403);
  }
  if (target.role.code === 'SUPER_ADMIN' && actor?.role !== 'SUPER_ADMIN') {
    throw new AppError('Only Super Admin can deactivate a Super Admin account', 403);
  }
  if (!isActive && target.role.code === 'SUPER_ADMIN') {
    const remaining = await repo.countActiveSuperAdmins(id);
    if (remaining < 1) throw new AppError('Cannot deactivate the last active Super Admin', 400);
  }

  const updated = await repo.updateUser(id, { isActive });
  if (!isActive) await repo.revokeAllUserSessions(id);

  await repo.writeAuditLog({
    actorId: actor?.id,
    targetUserId: id,
    action: isActive ? 'ACCOUNT_ACTIVATED' : 'ACCOUNT_DEACTIVATED',
  });

  return updated;
};

const revokeSessions = async (id, actor) => {
  const target = await repo.findUserById(id);
  if (!target) throw new AppError('User not found', 404);
  await repo.revokeAllUserSessions(id);
  await repo.writeAuditLog({
    actorId: actor?.id,
    targetUserId: id,
    action: 'SESSIONS_REVOKED',
  });
};

const initiatePasswordReset = async (id, actor) => {
  const target = await repo.findUserById(id);
  if (!target) throw new AppError('User not found', 404);
  const rawToken = crypto.randomBytes(24).toString('hex');
  await repo.createResetToken({
    userId: id,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  await repo.writeAuditLog({
    actorId: actor?.id,
    targetUserId: id,
    action: 'PASSWORD_RESET_INITIATED',
  });
  return { resetToken: rawToken, expiresInMinutes: 60 };
};

const getUserActivity = async (id) => {
  const target = await repo.findUserById(id);
  if (!target) throw new AppError('User not found', 404);
  return repo.listUserActivity(id);
};

const listRoles = () => repo.listRoles();

const getRole = async (id) => {
  const role = await repo.findRoleById(id);
  if (!role) throw new AppError('Role not found', 404);
  return role;
};

const createRole = async (payload, actor) => {
  let permissionIds = payload.permissionIds || [];
  if (payload.duplicateFromRoleId && permissionIds.length === 0) {
    const source = await repo.findRoleById(payload.duplicateFromRoleId);
    if (source) permissionIds = source.permissions.map((p) => p.permissionId);
  }
  const role = await repo.createRole({ ...payload, permissionIds });
  await repo.writeAuditLog({
    actorId: actor?.id,
    action: 'ROLE_CREATED',
    metadata: { roleId: role.id, code: role.code },
  });
  return role;
};

const updateRole = async (id, payload, actor) => {
  const role = await repo.findRoleById(id);
  if (!role) throw new AppError('Role not found', 404);
  if (role.isSystem) throw new AppError('System roles cannot be modified', 403);
  const updated = await repo.updateRole(id, payload);
  await repo.writeAuditLog({
    actorId: actor?.id,
    action: 'ROLE_UPDATED',
    metadata: { roleId: id },
  });
  return updated;
};

const deleteRole = async (id, actor) => {
  const role = await repo.findRoleById(id);
  if (!role) throw new AppError('Role not found', 404);
  if (role.isSystem) throw new AppError('System roles cannot be deleted', 403);
  if ((role._count?.users || 0) > 0) {
    throw new AppError('Cannot delete role with assigned users', 400);
  }
  await repo.deleteRole(id);
  await repo.writeAuditLog({
    actorId: actor?.id,
    action: 'ROLE_DELETED',
    metadata: { roleId: id, code: role.code },
  });
};

const getRolePermissions = async (id) => {
  const role = await getRole(id);
  return role.permissions.map((rp) => rp.permission);
};

const assignRolePermissions = async (roleId, permissionIds, actor) => {
  const role = await repo.findRoleById(roleId);
  if (!role) throw new AppError('Role not found', 404);
  if (role.code === 'SUPER_ADMIN') {
    throw new AppError('Super Admin permissions are fixed and cannot be restricted', 403);
  }
  const updated = await repo.assignRolePermissions(roleId, permissionIds);
  await repo.writeAuditLog({
    actorId: actor?.id,
    action: 'PERMISSIONS_UPDATED',
    metadata: { roleId, roleCode: role.code, count: permissionIds.length },
  });
  return updated;
};

const listPermissions = () => repo.listPermissions();

module.exports = {
  listUsers,
  getUser,
  createUser,
  updateUser,
  setUserStatus,
  revokeSessions,
  initiatePasswordReset,
  getUserActivity,
  listRoles,
  getRole,
  createRole,
  updateRole,
  deleteRole,
  getRolePermissions,
  assignRolePermissions,
  listPermissions,
};
