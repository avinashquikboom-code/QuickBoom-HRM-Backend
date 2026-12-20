const repo = require('../repositories/notifications.repository');
const { sendNotification } = require('../../../common/services/notificationService');

const listMyNotifications = (userId) => repo.listByUser(userId);
const markAsRead = (id, userId) => repo.markRead(id, userId);
const dispatch = (payload) => sendNotification(payload);

module.exports = { listMyNotifications, markAsRead, dispatch };
