const { prisma } = require('../../../common/config/database');
const { normalizeEmail, normalizePhone, isEmailIdentifier } = require('../../../common/utils/identity');

const userInclude = {
  role: { include: { permissions: { include: { permission: true } } } },
  customer: true,
};

const findUserByEmail = (email) => {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  return prisma.user.findUnique({
    where: { email: normalized },
    include: userInclude,
  });
};

const findUserByPhone = async (phone) => {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  const user = await prisma.user.findUnique({
    where: { phone: normalized },
    include: userInclude,
  });
  if (user) return user;

  const customer = await prisma.customer.findUnique({
    where: { phone: normalized },
    include: { user: { include: userInclude } },
  });
  return customer?.user || null;
};

const findUserByIdentifier = (identifier) => {
  if (!identifier) return null;
  return isEmailIdentifier(identifier) ? findUserByEmail(identifier) : findUserByPhone(identifier);
};

const findExistingConflict = async ({ email, phone }) => {
  const normalizedEmail = normalizeEmail(email);
  const normalizedPhone = normalizePhone(phone);

  if (normalizedEmail) {
    const existingUserByEmail = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (existingUserByEmail) return { field: 'email', reason: 'Email is already registered' };

    const existingCustomerByEmail = await prisma.customer.findFirst({
      where: { email: normalizedEmail, deletedAt: null },
    });
    if (existingCustomerByEmail) return { field: 'email', reason: 'Email is already registered to a customer account' };
  }

  if (normalizedPhone) {
    const existingUserByPhone = await prisma.user.findUnique({ where: { phone: normalizedPhone } });
    if (existingUserByPhone) return { field: 'phone', reason: 'Mobile number is already registered' };

    const existingCustomerByPhone = await prisma.customer.findUnique({ where: { phone: normalizedPhone } });
    if (existingCustomerByPhone) {
      return { field: 'phone', reason: 'Mobile number is already registered to a customer account' };
    }
  }

  return null;
};

const findUserById = (id) =>
  prisma.user.findUnique({
    where: { id },
    include: userInclude,
  });

const findRoleByCode = (code) => prisma.role.findUnique({ where: { code } });

const createCustomerUser = async ({ email, phone, fullName, passwordHash, roleId }) => {
  const normalizedEmail = normalizeEmail(email);
  const normalizedPhone = normalizePhone(phone);

  return prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        phone: normalizedPhone,
        fullName: String(fullName).trim(),
        passwordHash,
        roleId,
      },
      include: {
        role: { include: { permissions: { include: { permission: true } } } },
      },
    });

    const customer = await tx.customer.create({
      data: {
        userId: user.id,
        fullName: String(fullName).trim(),
        email: normalizedEmail,
        phone: normalizedPhone || `CUST-${Date.now()}`,
      },
    });

    return { user, customer };
  });
};

const createSession = (data) => prisma.userSession.create({ data });

const findSessionByTokenHash = (refreshTokenHash) =>
  prisma.userSession.findUnique({
    where: { refreshTokenHash },
    include: {
      user: {
        include: {
          role: { include: { permissions: { include: { permission: true } } } },
        },
      },
    },
  });

const revokeSession = (id) =>
  prisma.userSession.update({
    where: { id },
    data: { revokedAt: new Date() },
  });

const listUserSessions = (userId) =>
  prisma.userSession.findMany({
    where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: {
      id: true,
      deviceName: true,
      deviceId: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
      expiresAt: true,
    },
  });

const updateLastLogin = (userId) =>
  prisma.user.update({
    where: { id: userId },
    data: { lastLoginAt: new Date() },
  });

const createPasswordResetToken = (data) => prisma.passwordResetToken.create({ data });

const findPasswordResetToken = (tokenHash) =>
  prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

const completePasswordReset = (userId, tokenId, passwordHash) =>
  prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
    prisma.passwordResetToken.update({ where: { id: tokenId }, data: { usedAt: new Date() } }),
    prisma.userSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
  ]);

module.exports = {
  findUserByEmail,
  findUserByPhone,
  findUserByIdentifier,
  findExistingConflict,
  findUserById,
  findRoleByCode,
  createCustomerUser,
  createSession,
  findSessionByTokenHash,
  revokeSession,
  listUserSessions,
  updateLastLogin,
  createPasswordResetToken,
  findPasswordResetToken,
  completePasswordReset,
};
