const { prisma } = require('../config/database');
const { getMessaging } = require('../config/firebase');
const logger = require('../utils/logger');

const sendNotification = async ({ userId, title, body, type = 'GENERAL', data = {}, fcmToken = null }) => {
  let notification = null;
  if (userId) {
    notification = await prisma.notification.create({
      data: {
        userId,
        title,
        body,
        type,
        data,
      },
    });
  }

  if (fcmToken) {
    const messaging = getMessaging();
    if (messaging) {
      try {
        await messaging.send({
          token: fcmToken,
          notification: { title, body },
          data: Object.fromEntries(
            Object.entries(data).map(([k, v]) => [k, String(v)])
          ),
        });
      } catch (err) {
        logger.warn('FCM send failed', { error: err.message, userId });
      }
    } else {
      logger.info('FCM push skipped (Firebase not configured)', { userId, title });
    }
  }

  return notification;
};

module.exports = {
  sendNotification,
};
