const success = (res, { statusCode = 200, message = 'Operation successful', data = {}, meta = {} } = {}) => {
  return res.status(statusCode).json({
    success: true,
    message,
    data,
    meta,
  });
};

const created = (res, { message = 'Created successfully', data = {}, meta = {} } = {}) => {
  return success(res, { statusCode: 201, message, data, meta });
};

const error = (res, { statusCode = 500, message = 'Internal server error', errors = [], code = null } = {}) => {
  return res.status(statusCode).json({
    success: false,
    ...(code ? { code } : {}),
    message,
    errors,
  });
};

module.exports = {
  success,
  created,
  error,
};
