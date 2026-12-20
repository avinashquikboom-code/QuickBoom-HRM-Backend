const { prisma } = require('../../../common/config/database');
const auditLogService = require('../../../common/audit/auditLog.service');

const USER_SAFE_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  avatarUrl: true,
  department: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  role: {
    select: {
      id: true,
      code: true,
      name: true,
      isSystem: true,
      permissions: { include: { permission: true } },
    },
  },
};

const listAdminUsers = async ({ skip, limit, search, roleCode, isActive }) => {
  const baseWhere = {
    deletedAt: null,
    role: { code: { not: 'CUSTOMER' } },
  };

  const where = {
    ...baseWhere,
    ...(roleCode ? { role: { code: roleCode } } : {}),
    ...(typeof isActive === 'boolean' ? { isActive } : {}),
    ...(search
      ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
          ],
        }
      : {}),
  };

  const [items, total, activeCount, inactiveCount] = await Promise.all([
    prisma.user.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: USER_SAFE_SELECT,
    }),
    prisma.user.count({ where }),
    prisma.user.count({ where: { ...baseWhere, isActive: true } }),
    prisma.user.count({ where: { ...baseWhere, isActive: false } }),
  ]);

  return {
    items,
    total,
    stats: {
      total: activeCount + inactiveCount,
      active: activeCount,
      inactive: inactiveCount,
    },
  };
};

const findUserById = (id) =>
  prisma.user.findFirst({
    where: { id, deletedAt: null },
    select: {
      ...USER_SAFE_SELECT,
      sessions: {
        where: { revokedAt: null, expiresAt: { gt: new Date() } },
        orderBy: { createdAt: 'desc' },
        select: { id: true, deviceName: true, ipAddress: true, createdAt: true, expiresAt: true },
      },
    },
  });

const findUserByEmail = (email) =>
  prisma.user.findUnique({ where: { email: email.toLowerCase() } });

const findRoleByCode = (code) => prisma.role.findUnique({ where: { code } });
const findRoleById = (id) =>
  prisma.role.findUnique({
    where: { id },
    include: {
      permissions: { include: { permission: true } },
      users: {
        where: { deletedAt: null },
        select: { id: true, fullName: true, email: true, isActive: true },
      },
      _count: { select: { users: true, permissions: true } },
    },
  });

const countActiveSuperAdmins = (excludeUserId) =>
  prisma.user.count({
    where: {
      deletedAt: null,
      isActive: true,
      role: { code: 'SUPER_ADMIN' },
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
  });

const createUser = (data) =>
  prisma.user.create({ data, select: USER_SAFE_SELECT });

const updateUser = (id, data) =>
  prisma.user.update({ where: { id }, data, select: USER_SAFE_SELECT });

const revokeAllUserSessions = (userId) =>
  prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });

const createResetToken = (data) => prisma.passwordResetToken.create({ data });

const listRoles = () =>
  prisma.role.findMany({
    orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    include: {
      permissions: { include: { permission: true } },
      _count: { select: { users: true, permissions: true } },
    },
  });

const createRole = async ({ code, name, description, permissionIds }) =>
  prisma.$transaction(async (tx) => {
    const role = await tx.role.create({
      data: { code, name, description: description || null, isSystem: false, isActive: true },
    });
    if (permissionIds?.length) {
      await tx.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId: role.id, permissionId })),
      });
    }
    return tx.role.findUnique({
      where: { id: role.id },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { users: true, permissions: true } },
      },
    });
  });

const updateRole = (id, data) =>
  prisma.role.update({
    where: { id },
    data,
    include: { _count: { select: { users: true, permissions: true } } },
  });

const deleteRole = (id) => prisma.role.delete({ where: { id } });

const assignRolePermissions = (roleId, permissionIds) =>
  prisma.$transaction(async (tx) => {
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (permissionIds.length) {
      await tx.rolePermission.createMany({
        data: permissionIds.map((permissionId) => ({ roleId, permissionId })),
      });
    }
    return tx.role.findUnique({
      where: { id: roleId },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { users: true, permissions: true } },
      },
    });
  });

const listPermissions = () =>
  prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] });

const writeAuditLog = ({ actorId, targetUserId, action, metadata = {} }) =>
  auditLogService.record({
    actorId: actorId || null,
    targetUserId: targetUserId || null,
    action,
    module: action.includes('PASSWORD') || action.includes('SESSION') ? 'Authentication' : 'Users & Roles',
    entityType: action.includes('ROLE') || action.includes('PERMISSION') ? 'Role' : 'User',
    entityId: targetUserId || metadata?.roleId || null,
    description: `${action}${metadata?.roleCode ? ` (${metadata.roleCode})` : ''}`,
    metadata,
  });

const listUserActivity = (targetUserId) =>
  prisma.auditLog.findMany({
    where: { targetUserId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

module.exports = {
  listAdminUsers,
  findUserById,
  findUserByEmail,
  findRoleByCode,
  findRoleById,
  countActiveSuperAdmins,
  createUser,
  updateUser,
  revokeAllUserSessions,
  createResetToken,
  listRoles,
  createRole,
  updateRole,
  deleteRole,
  assignRolePermissions,
  listPermissions,
  writeAuditLog,
  listUserActivity,
};
