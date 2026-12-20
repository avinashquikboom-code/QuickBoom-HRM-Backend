const winston = require('winston');
const env = require('../config/environment');

const { combine, timestamp, errors, json, colorize, printf } = winston.format;

const devFormat = printf(({ level, message, timestamp: ts, ...meta }) => {
  const metaStr = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  return `${ts} [${level}]: ${message}${metaStr}`;
});

const logger = winston.createLogger({
  level: env.logLevel,
  format: combine(
    timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    errors({ stack: true }),
    env.env === 'production' ? json() : combine(colorize(), devFormat)
  ),
  defaultMeta: { service: 'hopkid-backend' },
  transports: [
    new winston.transports.Console(),
  ],
});

module.exports = logger;
