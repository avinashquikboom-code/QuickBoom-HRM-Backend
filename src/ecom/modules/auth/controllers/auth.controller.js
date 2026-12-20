const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const authService = require('../services/auth.service');

const register = asyncHandler(async (req, res) => {
  const data = await authService.register(req.body, {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });
  return apiResponse.created(res, { message: 'Registration successful', data });
});

const login = asyncHandler(async (req, res) => {
  const data = await authService.login(req.body, {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });
  return apiResponse.success(res, { message: 'Login successful', data });
});

const refresh = asyncHandler(async (req, res) => {
  const data = await authService.refresh(req.body.refreshToken, {
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
  });
  return apiResponse.success(res, { message: 'Token refreshed', data });
});

const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.body?.refreshToken);
  return apiResponse.success(res, { message: 'Logged out successfully' });
});

const me = asyncHandler(async (req, res) => {
  return apiResponse.success(res, { message: 'Authenticated user', data: req.user });
});

const sessions = asyncHandler(async (req, res) => {
  const data = await authService.getSessions(req.user.id);
  return apiResponse.success(res, { message: 'Active sessions', data });
});

const revokeSession = asyncHandler(async (req, res) => {
  await authService.revokeUserSession(req.user.id, req.params.sessionId);
  return apiResponse.success(res, { message: 'Session revoked' });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const data = await authService.forgotPassword(req.body.email);
  return apiResponse.success(res, { message: data.message, data });
});

const resetPassword = asyncHandler(async (req, res) => {
  const data = await authService.resetPassword(req.body);
  return apiResponse.success(res, { message: data.message });
});

module.exports = {
  register,
  login,
  refresh,
  logout,
  me,
  sessions,
  revokeSession,
  forgotPassword,
  resetPassword,
};
