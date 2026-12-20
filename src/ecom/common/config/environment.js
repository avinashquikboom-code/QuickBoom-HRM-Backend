require('dotenv').config();

const parseOrigins = (raw) => {
  if (!raw) return ['*'];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

module.exports = {
  env: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.PORT || '4000', 10),
  host: process.env.HOST || '0.0.0.0',
  appName: process.env.APP_NAME || 'Hopkid Centralized Backend',
  apiPrefix: process.env.API_PREFIX || '/api/v1',
  databaseUrl: process.env.ECOM_DATABASE_URL || process.env.DATABASE_URL || '',
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET || 'dev_access_secret_change_in_prod',
    refreshSecret: process.env.JWT_REFRESH_SECRET || process.env.JWT_SECRET || 'dev_refresh_secret_change_in_prod',
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '1d',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '1d',
    sessionMaxAgeMs: 24 * 60 * 60 * 1000,
  },
  corsOrigins: parseOrigins(process.env.CORS_ORIGINS),
  rateLimit: {
    windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
    max: parseInt(process.env.RATE_LIMIT_MAX || '300', 10),
  },
  aws: {
    region: process.env.AWS_REGION || 'ap-south-1',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    bucket: process.env.AWS_S3_BUCKET || '',
    publicUrl: process.env.AWS_S3_PUBLIC_URL || '',
  },
  firebaseServiceAccountJson: process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '',
  hrmLegacyBaseUrl: process.env.HRM_LEGACY_BASE_URL || 'http://localhost:5004',
  deliveryTrackingEnabled: process.env.DELIVERY_TRACKING_ENABLED !== 'false',
  logLevel: process.env.LOG_LEVEL || 'info',
};
