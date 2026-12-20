const { prisma } = require('../config/database');
const logger = require('../utils/logger');
const { getAuditContext } = require('./auditContext');

const SENSITIVE_KEY_RE =
  /(password|secret|token|apikey|api_key|accesskey|access_key|privatekey|private_key|credential|serviceaccountjson|webhooksecret|authorization|cookie|passcode|pin|cvv)/i;

const sanitizeText = (val, maxLen = 500) => {
  if (val === null || val === undefined) return null;
  return String(val).replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, maxLen);
};

const sanitizeData = (input, depth = 0) => {
  if (input === null || input === undefined) return null;
  if (depth > 5) return '[TRUNCATED]';
  if (Array.isArray(input)) {
    return input.slice(0, 50).map((item) => sanitizeData(item, depth + 1));
  }
  if (input instanceof Date) {
    return input.toISOString();
  }
  if (typeof input === 'object' && typeof input.toJSON === 'function') {
    return input.toJSON();
  }
  if (typeof input === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(input)) {
      if (SENSITIVE_KEY_RE.test(k)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeData(v, depth + 1);
      }
    }
    return out;
  }
  if (typeof input === 'string') {
    return input.length > 1000 ? `${input.slice(0, 1000)}…` : input;
  }
  return input;
};

const computeSanitizedDiff = (beforeObj, afterObj) => {
  if (!beforeObj && !afterObj) return { beforeData: null, afterData: null };
  const cleanBefore = sanitizeData(beforeObj) || {};
  const cleanAfter = sanitizeData(afterObj) || {};
  if (typeof cleanBefore !== 'object' || typeof cleanAfter !== 'object') {
    return { beforeData: cleanBefore, afterData: cleanAfter };
  }

  const diffBefore = {};
  const diffAfter = {};
  const keys = new Set([...Object.keys(cleanBefore), ...Object.keys(cleanAfter)]);
  for (const key of keys) {
    if (key === 'updatedAt' || key === 'createdAt') continue;
    const b = cleanBefore[key];
    const a = cleanAfter[key];
    if (JSON.stringify(b) !== JSON.stringify(a)) {
      if (b !== undefined) diffBefore[key] = b;
      if (a !== undefined) diffAfter[key] = a;
    }
  }
  return {
    beforeData: Object.keys(diffBefore).length ? diffBefore : null,
    afterData: Object.keys(diffAfter).length ? diffAfter : null,
  };
};

const resolveActorSnapshot = async (actorId, explicitActor) => {
  const ctx = getAuditContext();
  const ctxActor = explicitActor || ctx.actor || null;
  const resolvedId = actorId || ctxActor?.id || null;

  let fullName = ctxActor?.fullName || null;
  let email = ctxActor?.email || null;
  let role = ctxActor?.role || null;

  if (resolvedId && (!fullName || !email || !role)) {
    try {
      const user = await prisma.user.findUnique({
        where: { id: resolvedId },
        select: { fullName: true, email: true, role: { select: { code: true } } },
      });
      if (user) {
        fullName = fullName || user.fullName;
        email = email || user.email;
        role = role || user.role?.code || null;
      }
    } catch {
      // ignore lookup failure
    }
  }

  return {
    actorUserId: resolvedId,
    actorNameSnapshot: sanitizeText(fullName, 120),
    actorEmailSnapshot: sanitizeText(email, 160),
    actorRoleSnapshot: sanitizeText(role, 60),
  };
};

const record = async ({
  actorId = null,
  actor = null,
  targetUserId = null,
  action,
  module = 'System',
  entityType = null,
  entityId = null,
  description = null,
  beforeData = null,
  afterData = null,
  metadata = {},
  status = 'SUCCESS',
  errorCode = null,
  useDiff = false,
}) => {
  try {
    const ctx = getAuditContext();
    const snapshot = await resolveActorSnapshot(actorId, actor);
    const diff = useDiff
      ? computeSanitizedDiff(beforeData, afterData)
      : {
          beforeData: beforeData ? sanitizeData(beforeData) : null,
          afterData: afterData ? sanitizeData(afterData) : null,
        };

    return await prisma.auditLog.create({
      data: {
        actorId: snapshot.actorUserId,
        actorUserId: snapshot.actorUserId,
        actorNameSnapshot: snapshot.actorNameSnapshot,
        actorEmailSnapshot: snapshot.actorEmailSnapshot,
        actorRoleSnapshot: snapshot.actorRoleSnapshot,
        targetUserId: targetUserId || null,
        action: sanitizeText(action, 80) || 'UNKNOWN',
        module: sanitizeText(module, 60) || 'System',
        entityType: sanitizeText(entityType, 60),
        entityId: sanitizeText(entityId, 120),
        description: sanitizeText(description, 500),
        beforeData: diff.beforeData,
        afterData: diff.afterData,
        metadata: sanitizeData(metadata) || {},
        ipAddress: ctx.ipAddress || null,
        userAgent: ctx.userAgent || null,
        requestMethod: ctx.requestMethod || null,
        apiRoute: ctx.apiRoute || null,
        requestId: ctx.requestId || null,
        status: status === 'FAILURE' ? 'FAILURE' : 'SUCCESS',
        errorCode: sanitizeText(errorCode, 80),
      },
    });
  } catch (err) {
    logger.error(`Failed to write audit log (${action}): ${err.message}`);
    return null;
  }
};

module.exports = {
  record,
  sanitizeData,
  computeSanitizedDiff,
};
