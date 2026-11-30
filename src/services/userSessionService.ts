import { prisma } from '../utils/db';
import { verifyRefreshToken, signAccessToken, signRefreshToken, UserJWTPayload } from '../utils/jwt';

class UserSessionService {
  /**
   * Create a new session for a user login
   */
  async createSession(userId: number, token: string, deviceInfo?: string, ipAddress?: string) {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7); // 7 days from now

    return prisma.userSession.upsert({
      where: { token },
      update: {
        userId,
        deviceInfo,
        ipAddress,
        expiresAt,
        isActive: true,
      },
      create: {
        userId,
        token,
        deviceInfo,
        ipAddress,
        expiresAt,
        isActive: true,
      },
    });
  }

  /**
   * Rotate a refresh token
   * Old token is invalidated, new token pair is generated and saved as a new session
   */
  async rotateToken(oldToken: string, deviceInfo?: string, ipAddress?: string): Promise<{ accessToken: string; refreshToken: string; payload: UserJWTPayload } | null> {
    try {
      // 1. Verify old refresh token
      const payload = verifyRefreshToken(oldToken);
      
      // 2. Find active session
      const session = await prisma.userSession.findUnique({
        where: { token: oldToken },
      });

      if (!session || session.expiresAt <= new Date()) {
        // Signed out or naturally expired: refuse, but do not touch the user's other sessions.
        return null;
      }
      if (!session.isActive) {
        // An already-rotated refresh token was replayed: revoke all sessions for security.
        await this.revokeAllSessions(session.userId);
        return null;
      }

      // Check whether user and linked employee are active
      const user = await prisma.user.findUnique({
        where: { id: payload.id },
        select: {
          id: true,
          isActive: true,
          role: true,
          employee: {
            select: { id: true, status: true },
          },
        },
      });

      const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
      const isEmployeeInactive = user?.employee?.status && user.employee.status.toLowerCase() !== 'active';
      if (!user || !user.isActive || (!isAdmin && isEmployeeInactive)) {
        await this.revokeAllSessions(session.userId);
        return null;
      }

      // 3. Invalidate old session
      await prisma.userSession.update({
        where: { id: session.id },
        data: { isActive: false },
      });

      // 4. Generate new tokens
      const newPayload: UserJWTPayload = {
        id: payload.id,
        email: payload.email,
        role: payload.role,
      };
      const newRefreshToken = signRefreshToken(newPayload);

      // 5. Create new session and bind the access token to it, so logout revokes both
      const newSession = await this.createSession(payload.id, newRefreshToken, deviceInfo || session.deviceInfo || undefined, ipAddress || session.ipAddress || undefined);
      const newAccessToken = signAccessToken({ ...newPayload, sid: newSession.id });

      return {
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
        payload: newPayload,
      };
    } catch (error) {
      console.error('Refresh token rotation failed:', error);
      return null;
    }
  }

  /**
   * Revoke a single session by token
   */
  async revokeSession(token: string) {
    // expiresAt = now ends the session outright: access tokens bound to it stop working
    // immediately. (Rotation only flips isActive, so in-flight requests on the previous
    // access token keep working until that token's own 1h expiry.)
    return prisma.userSession.updateMany({
      where: { token },
      data: { isActive: false, expiresAt: new Date() },
    });
  }

  /** End the session an access token is bound to (its `sid`), scoped to that user. */
  async revokeSessionById(sessionId: number, userId: number) {
    return prisma.userSession.updateMany({
      where: { id: sessionId, userId },
      data: { isActive: false, expiresAt: new Date() },
    });
  }

  /**
   * Revoke all sessions for a user
   */
  async revokeAllSessions(userId: number) {
    return prisma.userSession.updateMany({
      where: { userId, expiresAt: { gt: new Date() } },
      data: { isActive: false, expiresAt: new Date() },
    });
  }

  /**
   * Get active sessions for a user
   */
  async getActiveSessions(userId: number) {
    return prisma.userSession.findMany({
      where: {
        userId,
        isActive: true,
        expiresAt: { gte: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });
  }
}

export default new UserSessionService();
