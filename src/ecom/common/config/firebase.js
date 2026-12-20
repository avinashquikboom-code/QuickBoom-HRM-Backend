const admin = require('firebase-admin');
const env = require('./environment');
const logger = require('../utils/logger');

let firebaseApp = null;

const initializeFirebase = () => {
  if (firebaseApp) return firebaseApp;
  if (!env.firebaseServiceAccountJson) {
    logger.info('Firebase service account not configured; push notifications will run in stub/log mode');
    return null;
  }

  try {
    const serviceAccount = JSON.parse(env.firebaseServiceAccountJson);
    firebaseApp = admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    });
    logger.info('Firebase Admin SDK initialized');
    return firebaseApp;
  } catch (err) {
    logger.warn('Failed to initialize Firebase Admin SDK', { error: err.message });
    return null;
  }
};

const getMessaging = () => {
  const app = initializeFirebase();
  return app ? admin.messaging(app) : null;
};

module.exports = {
  initializeFirebase,
  getMessaging,
};
