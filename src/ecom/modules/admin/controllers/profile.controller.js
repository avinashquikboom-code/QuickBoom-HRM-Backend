const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const profileService = require('../services/profile.service');

const getMe = asyncHandler(async (req, res) => {
  const data = await profileService.getMe(req.user.id);
  return apiResponse.success(res, { message: 'Profile retrieved', data });
});

const updateProfile = asyncHandler(async (req, res) => {
  const data = await profileService.updateMyProfile(req.user.id, req.body);
  return apiResponse.success(res, { message: 'Profile updated', data });
});

const uploadAvatar = asyncHandler(async (req, res) => {
  const data = await profileService.updateMyAvatar(req.user.id, req.file);
  return apiResponse.success(res, { message: 'Avatar updated', data });
});

const changePassword = asyncHandler(async (req, res) => {
  await profileService.changeMyPassword(req.user.id, req.user.sessionId, req.body);
  return apiResponse.success(res, { message: 'Password updated successfully' });
});

const getActivity = asyncHandler(async (req, res) => {
  const data = await profileService.getMyActivity(req.user.id);
  return apiResponse.success(res, { message: 'Activity history retrieved', data });
});

const getNotifPrefs = asyncHandler(async (req, res) => {
  const data = await profileService.getNotificationPreferences(req.user.id);
  return apiResponse.success(res, { message: 'Notification preferences retrieved', data });
});

const updateNotifPrefs = asyncHandler(async (req, res) => {
  const data = await profileService.updateNotificationPreferences(req.user.id, req.body);
  return apiResponse.success(res, { message: 'Notification preferences saved', data });
});

const listSessions = asyncHandler(async (req, res) => {
  const data = await profileService.listMySessions(req.user.id, req.user.sessionId);
  return apiResponse.success(res, { message: 'Active sessions retrieved', data });
});

const revokeSession = asyncHandler(async (req, res) => {
  await profileService.revokeMySession(req.user.id, req.params.id);
  return apiResponse.success(res, { message: 'Session revoked' });
});

module.exports = {
  getMe,
  updateProfile,
  uploadAvatar,
  changePassword,
  getActivity,
  getNotifPrefs,
  updateNotifPrefs,
  listSessions,
  revokeSession,
};
