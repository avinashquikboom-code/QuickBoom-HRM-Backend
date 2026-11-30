import jwt from 'jsonwebtoken';
import crypto from 'crypto';

const JWT_SECRET = process.env.JWT_SECRET || 'quickboom_secret_key_12345_67890';
const REFRESH_SECRET = process.env.REFRESH_SECRET || 'quickboom_refresh_secret_key_12345_67890';

export interface UserJWTPayload {
  id: number;
  email?: string | null;
  role: string;
  employeeId?: number;
  storeId?: number;
  storeCode?: string;
  storeName?: string;
  storeIsActive?: boolean;
  isPosStoreSession?: boolean;
  credentialVersion?: string;
  /** UserSession.id backing this access token; revoked sessions reject the token. */
  sid?: number;
}

// Access token - short-lived (1 hour)
export const signAccessToken = (payload: UserJWTPayload): string => {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
};

// Refresh token - long-lived (7 days) with unique jti
export const signRefreshToken = (payload: UserJWTPayload): string => {
  return jwt.sign(payload, REFRESH_SECRET, { expiresIn: '7d', jwtid: crypto.randomUUID() });
};

// Legacy function for backward compatibility - uses refresh token expiration
export const signToken = (payload: UserJWTPayload): string => {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
};

export const verifyToken = (token: string): UserJWTPayload => {
  return jwt.verify(token, JWT_SECRET) as UserJWTPayload;
};

export const verifyRefreshToken = (token: string): UserJWTPayload => {
  return jwt.verify(token, REFRESH_SECRET) as UserJWTPayload;
};

export const verifyTokenIgnoreExpiration = (token: string): UserJWTPayload => {
  return jwt.verify(token, JWT_SECRET, { ignoreExpiration: true }) as UserJWTPayload;
};

