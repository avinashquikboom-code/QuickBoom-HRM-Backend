const jwt = require('jsonwebtoken');
const env = require('../config/environment');
const { prisma } = require('../config/database');
const AppError = require('../utils/appError');
const asyncHandler = require('../utils/asyncHandler');
const { setAuditActor } = require('../audit/auditContext');

const extractBearerToken = (req) => {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
};

const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw new AppError('Authentication required', 401);
  }

  let decoded;
  try {
    decoded = jwt.verify(token, env.jwt.accessSecret);
  } catch {
    throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
  }

  if (decoded.sid) {
    const session = await prisma.userSession.findUnique({
      where: { id: decoded.sid },
      select: { id: true, revokedAt: true, expiresAt: true },
    });
    if (!session || session.revokedAt) {
      throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
    }
    if (session.expiresAt <= new Date()) {
      await prisma.userSession
        .update({ where: { id: session.id }, data: { revokedAt: new Date() } })
        .catch(() => {});
      throw new AppError('Your session has expired. Please log in again.', 401, [], 'SESSION_EXPIRED');
    }
  }

  const user = await prisma.user.findUnique({
    where: { id: decoded.sub },
    include: {
      role: {
        include: {
          permissions: { include: { permission: true } },
        },
      },
      customer: { select: { id: true } },
    },
  });

  if (!user || !user.isActive || user.deletedAt) {
    throw new AppError('Account is inactive or not found', 401);
  }

  req.user = {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role.code,
    permissions: user.role.permissions.map((rp) => rp.permission.code),
    customerId: user.customer?.id || null,
    sessionId: decoded.sid || null,
  };
  setAuditActor(req.user);

  next();
});

const optionalAuth = async (req, _res, next) => {
  const token = extractBearerToken(req);
  if (!token) return next();

  try {
    const decoded = jwt.verify(token, env.jwt.accessSecret);
    const user = await prisma.user.findUnique({
      where: { id: decoded.sub },
      include: {
        role: true,
        customer: { select: { id: true } },
      },
    });
    if (user && user.isActive && !user.deletedAt) {
      req.user = {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role.code,
        customerId: user.customer?.id || null,
      };
    }
  } catch {
    // Ignore invalid optional token for public endpoints
  }
  return next();
};

module.exports = {
  authenticate,
  optionalAuth,
};
