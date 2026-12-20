const { AsyncLocalStorage } = require('node:async_hooks');
const { v4: uuidv4 } = require('uuid');

const auditStorage = new AsyncLocalStorage();

const sanitizeHeaderText = (val, maxLen = 250) => {
  if (!val || typeof val !== 'string') return null;
  return val.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLen) || null;
};

const extractClientIp = (req) => {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : req.ip || req.socket?.remoteAddress;
  return sanitizeHeaderText(raw, 64);
};

const auditContextMiddleware = (req, res, next) => {
  const incomingId = sanitizeHeaderText(req.headers['x-request-id'], 100);
  const requestId = incomingId || uuidv4();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const store = {
    requestId,
    ipAddress: extractClientIp(req),
    userAgent: sanitizeHeaderText(req.headers['user-agent'], 300),
    requestMethod: req.method,
    apiRoute: sanitizeHeaderText(req.originalUrl, 300),
    actor: null,
  };

  auditStorage.run(store, () => next());
};

const setAuditActor = (user) => {
  const store = auditStorage.getStore();
  if (store && user) {
    store.actor = {
      id: user.id || user.sub || null,
      fullName: user.fullName || null,
      email: user.email || null,
      role: user.role || null,
    };
  }
};

const getAuditContext = () => auditStorage.getStore() || {};

module.exports = {
  auditContextMiddleware,
  setAuditActor,
  getAuditContext,
};
