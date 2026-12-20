const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const env = require('../../../common/config/environment');
const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const { normalizeEmail, normalizePhone } = require('../../../common/utils/identity');
const authRepo = require('../repositories/auth.repository');

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

const signAccessToken = (user, sessionId, expiresIn = env.jwt.accessExpiresIn) =>
  jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role.code,
      sid: sessionId,
    },
    env.jwt.accessSecret,
    { expiresIn }
  );

const signRefreshToken = (user, sessionId, expiresIn = env.jwt.refreshExpiresIn) =>
  jwt.sign(
    {
      sub: user.id,
      sid: sessionId,
      jti: crypto.randomUUID(),
    },
    env.jwt.refreshSecret,
    { expiresIn }
  );

const issueSession = async (user, customerId, payload = {}, context = {}) => {
  const sessionMaxAgeMs = env.jwt.sessionMaxAgeMs || 24 * 60 * 60 * 1000;
  const sessionId = crypto.randomUUID();
  const refreshToken = signRefreshToken(user, sessionId);
  const accessToken = signAccessToken(user, sessionId);
  const expiresAt = new Date(Date.now() + sessionMaxAgeMs);

  await authRepo.createSession({
    id: sessionId,
    userId: user.id,
    refreshTokenHash: hashToken(refreshToken),
    deviceName: payload.deviceName || null,
    deviceId: payload.deviceId || null,
    fcmToken: payload.fcmToken || null,
    ipAddress: context.ipAddress || null,
    userAgent: context.userAgent || null,
    expiresAt,
  });

  await authRepo.updateLastLogin(user.id);

  return {
    accessToken,
    refreshToken,
    user: {
      id: user.id,
      email: user.email,
      phone: user.phone || null,
      fullName: user.fullName,
      role: user.role.code,
      permissions: (user.role.permissions || []).map((rp) => rp.permission.code),
      customerId: customerId || user.customer?.id || null,
    },
  };
};

const register = async (payload, context = {}) => {
  const normalizedEmail = normalizeEmail(payload.email);
  const normalizedPhone = normalizePhone(payload.phone);
  const fullName = String(payload.fullName || payload.name || '').trim();

  const conflict = await authRepo.findExistingConflict({
    email: normalizedEmail,
    phone: normalizedPhone,
  });
  if (conflict) {
    throw new AppError(conflict.reason, 409);
  }

  const role = await authRepo.findRoleByCode(payload.roleCode || 'CUSTOMER');
  if (!role) {
    throw new AppError('Customer role is not configured; run seed first', 500);
  }

  const passwordHash = await bcrypt.hash(payload.password, 10);
  const { user, customer } = await authRepo.createCustomerUser({
    email: normalizedEmail,
    phone: normalizedPhone,
    fullName,
    passwordHash,
    roleId: role.id,
  });

  const session = await issueSession(user, customer.id, payload, context);

  return {
    ...session,
    id: user.id,
    email: user.email,
    phone: user.phone || null,
    fullName: user.fullName,
    role: user.role.code,
    customerId: customer.id,
  };
};

const login = async (payload, context = {}) => {
  const identifier = payload.identifier || payload.email || payload.phone;
  const user = await authRepo.findUserByIdentifier(identifier);
  if (!user || user.deletedAt || !user.isActive) {
    await auditLogService.record({
      action: 'LOGIN_FAILURE',
      module: 'Authentication',
      entityType: 'User',
      description: `Failed login attempt for ${identifier}`,
      metadata: { identifier, reason: 'USER_NOT_FOUND_OR_INACTIVE' },
      status: 'FAILURE',
      errorCode: 'INVALID_CREDENTIALS',
    });
    throw new AppError('Invalid credentials', 401);
  }

  const valid = await bcrypt.compare(payload.password, user.passwordHash);
  if (!valid) {
    await auditLogService.record({
      actorId: user.id,
      actor: { id: user.id, fullName: user.fullName, email: user.email, role: user.role.code },
      action: 'LOGIN_FAILURE',
      module: 'Authentication',
      entityType: 'User',
      entityId: user.id,
      description: `Failed login attempt (wrong password) for ${user.email}`,
      status: 'FAILURE',
      errorCode: 'INVALID_CREDENTIALS',
    });
    throw new AppError('Invalid credentials', 401);
  }

  const session = await issueSession(user, user.customer?.id || null, payload, context);

  await auditLogService.record({
    actorId: user.id,
    actor: { id: user.id, fullName: user.fullName, email: user.email, role: user.role.code },
    action: 'LOGIN_SUCCESS',
    module: 'Authentication',
    entityType: 'User',
    entityId: user.id,
    description: `${user.fullName} signed in (${payload.deviceName || 'Web/App'})`,
    metadata: { deviceName: payload.deviceName || null },
  });

  return session;
};

const refresh = async (refreshToken, context = {}) => {
  try {
    jwt.verify(refreshToken, env.jwt.refreshSecret);
  } catch {
    throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
  }

  const tokenHash = hashToken(refreshToken);
  const session = await authRepo.findSessionByTokenHash(tokenHash);
  if (!session || session.revokedAt) {
    throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
  }

  if (session.expiresAt <= new Date()) {
    await authRepo.revokeSession(session.id).catch(() => {});
    throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
  }

  if (!session.user.isActive || session.user.deletedAt) {
    throw new AppError('Account is inactive', 401);
  }

  await authRepo.revokeSession(session.id);

  // Enforce absolute 24-hour session lifetime: do not extend expiresAt on rotation
  const remainingSec = Math.max(Math.floor((session.expiresAt.getTime() - Date.now()) / 1000), 1);
  const newSessionId = crypto.randomUUID();
  const newRefreshToken = signRefreshToken(session.user, newSessionId, remainingSec);
  const newAccessToken = signAccessToken(session.user, newSessionId, remainingSec);

  await authRepo.createSession({
    id: newSessionId,
    userId: session.user.id,
    refreshTokenHash: hashToken(newRefreshToken),
    deviceName: session.deviceName,
    deviceId: session.deviceId,
    fcmToken: session.fcmToken,
    ipAddress: context.ipAddress || session.ipAddress,
    userAgent: context.userAgent || session.userAgent,
    expiresAt: session.expiresAt,
  });

  return {
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
  };
};

const logout = async (refreshToken) => {
  if (!refreshToken) return;
  const session = await authRepo.findSessionByTokenHash(hashToken(refreshToken));
  if (session && !session.revokedAt) {
    await authRepo.revokeSession(session.id);
    await auditLogService.record({
      actorId: session.userId,
      action: 'LOGOUT',
      module: 'Authentication',
      entityType: 'UserSession',
      entityId: session.id,
      description: 'User logged out and revoked session',
    });
  }
};

const getSessions = (userId) => authRepo.listUserSessions(userId);

const revokeUserSession = async (userId, sessionId) => {
  const sessions = await authRepo.listUserSessions(userId);
  const target = sessions.find((s) => s.id === sessionId);
  if (!target) throw new AppError('Session not found', 404);
  await authRepo.revokeSession(sessionId);
  await auditLogService.record({
    actorId: userId,
    action: 'SESSION_REVOKED',
    module: 'Authentication',
    entityType: 'UserSession',
    entityId: sessionId,
    description: `Revoked active session ${sessionId}`,
  });
};

const forgotPassword = async (email) => {
  const user = await authRepo.findUserByEmail(email);
  if (!user) {
    return { message: 'If that email exists, a reset token has been generated' };
  }

  const rawToken = crypto.randomBytes(24).toString('hex');
  await authRepo.createPasswordResetToken({
    userId: user.id,
    tokenHash: hashToken(rawToken),
    expiresAt: new Date(Date.now() + 30 * 60 * 1000),
  });

  return {
    message: 'Password reset token generated',
    ...(env.env !== 'production' ? { resetToken: rawToken } : {}),
  };
};

const resetPassword = async ({ token, newPassword }) => {
  const record = await authRepo.findPasswordResetToken(hashToken(token));
  if (!record || record.usedAt || record.expiresAt < new Date()) {
    throw new AppError('Invalid or expired password reset token', 400);
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  await authRepo.completePasswordReset(record.userId, record.id, passwordHash);
  await auditLogService.record({
    actorId: record.userId,
    action: 'PASSWORD_RESET',
    module: 'Authentication',
    entityType: 'User',
    entityId: record.userId,
    description: 'Password reset completed via reset token',
  });
  return { message: 'Password updated successfully' };
};

module.exports = {
  register,
  login,
  refresh,
  logout,
  getSessions,
  revokeUserSession,
  forgotPassword,
  resetPassword,
};
