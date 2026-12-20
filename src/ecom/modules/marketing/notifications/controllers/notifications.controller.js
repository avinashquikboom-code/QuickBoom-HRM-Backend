const asyncHandler = require('../../../../common/utils/asyncHandler');
const apiResponse = require('../../../../common/utils/apiResponse');
const service = require('../services/notifications.service');

const stats = asyncHandler(async (_req, res) => {
  const data = await service.getStats();
  return apiResponse.success(res, { message: 'Notification statistics retrieved', data });
});

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listNotifications(req.query);
  return apiResponse.success(res, { message: 'Notifications retrieved', data: items, meta });
});

const detail = asyncHandler(async (req, res) => {
  const data = await service.getNotificationById(req.params.id);
  return apiResponse.success(res, { message: 'Notification retrieved', data });
});

const create = asyncHandler(async (req, res) => {
  const data = await service.createNotification(req.body, req.user.id);
  return apiResponse.created(res, { message: 'Notification created', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await service.updateNotification(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Notification updated', data });
});

const sendNow = asyncHandler(async (req, res) => {
  const data = await service.executeNotificationDispatch(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Notification dispatched', data });
});

const schedule = asyncHandler(async (req, res) => {
  const data = await service.scheduleNotification(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Notification scheduled', data });
});

const cancel = asyncHandler(async (req, res) => {
  const data = await service.cancelNotification(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Notification cancelled', data });
});

const duplicate = asyncHandler(async (req, res) => {
  const data = await service.duplicateNotification(req.params.id, req.user.id);
  return apiResponse.created(res, { message: 'Notification duplicated', data });
});

const recipients = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getRecipients(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Notification recipients retrieved', data: items, meta });
});

const deliveryLogs = asyncHandler(async (req, res) => {
  const { items, meta } = await service.getDeliveryLogs(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Delivery logs retrieved', data: items, meta });
});

const analytics = asyncHandler(async (req, res) => {
  const data = await service.getAnalytics(req.params.id);
  return apiResponse.success(res, { message: 'Notification analytics retrieved', data });
});

const exportCsv = asyncHandler(async (req, res) => {
  const csv = await service.exportNotificationsCsv(req.query, req.user.id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-notifications.csv"');
  return res.status(200).send(csv);
});

module.exports = {
  stats,
  list,
  detail,
  create,
  update,
  sendNow,
  schedule,
  cancel,
  duplicate,
  recipients,
  deliveryLogs,
  analytics,
  exportCsv,
};
