const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/notifications.service');

const list = asyncHandler(async (req, res) => {
  const data = await service.listMyNotifications(req.user.id);
  return apiResponse.success(res, { message: 'Notifications retrieved', data });
});

const markRead = asyncHandler(async (req, res) => {
  await service.markAsRead(req.params.id, req.user.id);
  return apiResponse.success(res, { message: 'Notification marked as read' });
});

const send = asyncHandler(async (req, res) => {
  const data = await service.dispatch(req.body);
  return apiResponse.created(res, { message: 'Notification dispatched', data });
});

module.exports = { list, markRead, send };
