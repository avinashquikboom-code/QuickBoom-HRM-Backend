const bcrypt = require('bcryptjs');
const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { uploadFile } = require('../../../common/services/storageService');
const adminRepo = require('../repositories/admin.repository');

const PROFILE_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  avatarUrl: true,
  department: true,
  designation: true,
  preferredLanguage: true,
  timeZone: true,
  notificationPreferences: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  role: { select: { id: true, code: true, name: true } },
};

const DEFAULT_NOTIF_PREFS = {
  emailNotifications: true,
  inAppNotifications: true,
  securityAlerts: true,
  orderNotifications: true,
  inventoryAlerts: true,
  marketingNotifications: false,
};

const getMe = async (userId) => {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: PROFILE_SELECT });
  if (!user) throw new AppError('User profile not found', 404);
  return user;
};

const updateMyProfile = async (userId, payload) => {
  const data = {};
  if (payload.fullName !== undefined) data.fullName = payload.fullName;
  if (payload.phone !== undefined) data.phone = payload.phone || null;
  if (payload.department !== undefined) data.department = payload.department || null;
  if (payload.designation !== undefined) data.designation = payload.designation || null;
  if (payload.preferredLanguage !== undefined) data.preferredLanguage = payload.preferredLanguage;
  if (payload.timeZone !== undefined) data.timeZone = payload.timeZone;

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
    select: PROFILE_SELECT,
  });

  await adminRepo.writeAuditLog({
    actorId: userId,
    targetUserId: userId,
    action: 'PROFILE_UPDATED',
    metadata: { fields: Object.keys(data) },
  });

  return updated;
};

const updateMyAvatar = async (userId, file) => {
  if (!file) throw new AppError('Avatar image file is required', 400);
  const uploaded = await uploadFile(file, 'avatars');
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { avatarUrl: uploaded.url },
    select: PROFILE_SELECT,
  });

  await adminRepo.writeAuditLog({
    actorId: userId,
    targetUserId: userId,
    action: 'AVATAR_UPDATED',
    metadata: { avatarUrl: uploaded.url },
  });

  return updated;
};

const changeMyPassword = async (userId, currentSessionId, { currentPassword, newPassword, revokeOtherSessions }) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw new AppError('User not found', 404);

  const valid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!valid) throw new AppError('Current password is incorrect', 400);

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.user.update({ where: { id: userId }, data: { passwordHash } });

  if (revokeOtherSessions) {
    await prisma.userSession.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(currentSessionId ? { id: { not: currentSessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  }

  await adminRepo.writeAuditLog({
    actorId: userId,
    targetUserId: userId,
    action: 'PASSWORD_CHANGED',
    metadata: { revokeOtherSessions: Boolean(revokeOtherSessions) },
  });
};

const getMyActivity = (userId) =>
  prisma.auditLog.findMany({
    where: { OR: [{ actorId: userId }, { targetUserId: userId }] },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });

const getNotificationPreferences = async (userId) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { notificationPreferences: true },
  });
  return { ...DEFAULT_NOTIF_PREFS, ...(user?.notificationPreferences || {}) };
};

const updateNotificationPreferences = async (userId, prefs) => {
  const current = await getNotificationPreferences(userId);
  const next = { ...current, ...prefs };
  await prisma.user.update({
    where: { id: userId },
    data: { notificationPreferences: next },
  });
  await adminRepo.writeAuditLog({
    actorId: userId,
    targetUserId: userId,
    action: 'NOTIFICATION_PREFERENCES_UPDATED',
  });
  return next;
};

const listMySessions = (userId, currentSessionId) =>
  prisma.userSession
    .findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        deviceName: true,
        ipAddress: true,
        userAgent: true,
        createdAt: true,
        expiresAt: true,
      },
    })
    .then((rows) => rows.map((r) => ({ ...r, isCurrent: r.id === currentSessionId })));

const revokeMySession = async (userId, sessionId) => {
  const session = await prisma.userSession.findFirst({ where: { id: sessionId, userId } });
  if (!session) throw new AppError('Session not found', 404);
  await prisma.userSession.update({ where: { id: sessionId }, data: { revokedAt: new Date() } });
  await adminRepo.writeAuditLog({
    actorId: userId,
    targetUserId: userId,
    action: 'SESSION_REVOKED',
    metadata: { sessionId },
  });
};

module.exports = {
  getMe,
  updateMyProfile,
  updateMyAvatar,
  changeMyPassword,
  getMyActivity,
  getNotificationPreferences,
  updateNotificationPreferences,
  listMySessions,
  revokeMySession,
};
