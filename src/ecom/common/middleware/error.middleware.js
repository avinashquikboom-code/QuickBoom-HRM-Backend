const logger = require('../utils/logger');
const apiResponse = require('../utils/apiResponse');
const env = require('../config/environment');

const notFoundHandler = (req, res) => {
  return apiResponse.error(res, {
    statusCode: 404,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
};

const errorHandler = (err, req, res, _next) => {
  let statusCode = err.statusCode || 500;
  let message = err.message || 'Internal server error';
  let errors = err.errors || [];

  if (err.code === 'P2002') {
    statusCode = 409;
    message = 'Duplicate record violates unique constraint';
    errors = err.meta?.target ? [{ field: err.meta.target, message }] : [];
  } else if (err.code === 'P2025') {
    statusCode = 404;
    message = 'Requested record not found';
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = err.message;
  }

  if (statusCode >= 500) {
    logger.error(message, {
      path: req.originalUrl,
      method: req.method,
      stack: env.env === 'development' ? err.stack : undefined,
    });
  }

  return apiResponse.error(res, {
    statusCode,
    message,
    errors,
    code: err.isOperational ? err.code : null,
  });
};

module.exports = {
  notFoundHandler,
  errorHandler,
};
