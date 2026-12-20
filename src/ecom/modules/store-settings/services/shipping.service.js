const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');
const { encryptSecrets, decryptSecrets, maskSecret } = require('../../../common/utils/secretCrypto');
const repo = require('../repositories/shipping.repository');

const normalizePincodes = (input) => {
  const arr = Array.isArray(input)
    ? input
    : typeof input === 'string'
      ? input.split(/[\s,;]+/)
      : [];
  return Array.from(new Set(arr.map((p) => String(p).trim()).filter(Boolean)));
};

const validatePincodeConflicts = async ({ pincodes, priority = 0, isActive = true, excludeId = null }) => {
  if (!isActive || pincodes.length === 0) return;
  const activeZones = await repo.findActiveZonesWithPincodes(excludeId);
  for (const z of activeZones) {
    if (z.priority === priority) {
      const overlap = pincodes.filter((p) => z.pincodes.includes(p));
      if (overlap.length > 0) {
        throw new AppError(
          `Pincode conflict with active zone "${z.zoneName}" (same priority ${priority}): ${overlap.slice(0, 5).join(', ')}`,
          409
        );
      }
    }
  }
};

const listShippingZones = async (query) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    ...(query.isActive !== undefined && query.isActive !== ''
      ? { isActive: query.isActive === 'true' || query.isActive === true }
      : {}),
    ...(query.state ? { state: { contains: String(query.state), mode: 'insensitive' } } : {}),
    ...(query.search
      ? {
          OR: [
            { zoneName: { contains: String(query.search), mode: 'insensitive' } },
            { state: { contains: String(query.search), mode: 'insensitive' } },
            { city: { contains: String(query.search), mode: 'insensitive' } },
            { pincodes: { has: String(query.search).trim() } },
          ],
        }
      : {}),
  };

  const [{ items, total }, stats] = await Promise.all([
    repo.listZones({ where, skip, limit }),
    repo.getZoneStats(),
  ]);

  return {
    items,
    stats,
    meta: buildPaginationMeta({ total, page, limit }),
  };
};

const getShippingZone = async (id) => {
  const zone = await repo.findZoneById(id);
  if (!zone) throw new AppError('Shipping zone not found', 404);
  return zone;
};

const createShippingZone = async (payload, actorId) => {
  const pincodes = normalizePincodes(payload.pincodes);
  await validatePincodeConflicts({
    pincodes,
    priority: payload.priority ?? 0,
    isActive: payload.isActive ?? true,
  });

  const created = await repo.createZone({
    ...payload,
    pincodes,
  });

  await auditLogService.record({
    actorId,
    action: 'SHIPPING_ZONE_CREATED',
    module: 'Settings',
    entityType: 'ShippingZone',
    entityId: created.id,
    description: `Created shipping zone "${created.zoneName}" (${pincodes.length} pincodes)`,
    afterData: created,
  });

  return created;
};

const updateShippingZone = async (id, payload, actorId) => {
  const existing = await repo.findZoneById(id);
  if (!existing) throw new AppError('Shipping zone not found', 404);

  const pincodes = payload.pincodes !== undefined ? normalizePincodes(payload.pincodes) : existing.pincodes;
  const nextPriority = payload.priority !== undefined ? payload.priority : existing.priority;
  const nextActive = payload.isActive !== undefined ? payload.isActive : existing.isActive;

  await validatePincodeConflicts({
    pincodes,
    priority: nextPriority,
    isActive: nextActive,
    excludeId: id,
  });

  const updated = await repo.updateZone(id, {
    ...payload,
    pincodes,
  });

  await auditLogService.record({
    actorId,
    action: 'SHIPPING_ZONE_UPDATED',
    module: 'Settings',
    entityType: 'ShippingZone',
    entityId: updated.id,
    description: `Updated shipping zone "${updated.zoneName}"`,
    beforeData: existing,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const toggleShippingZoneStatus = async (id, isActive, actorId) => {
  const existing = await repo.findZoneById(id);
  if (!existing) throw new AppError('Shipping zone not found', 404);

  if (isActive) {
    await validatePincodeConflicts({
      pincodes: existing.pincodes,
      priority: existing.priority,
      isActive: true,
      excludeId: id,
    });
  }

  const updated = await repo.updateZone(id, { isActive });
  await auditLogService.record({
    actorId,
    action: 'SHIPPING_ZONE_STATUS_CHANGED',
    module: 'Settings',
    entityType: 'ShippingZone',
    entityId: updated.id,
    description: `${isActive ? 'Activated' : 'Deactivated'} shipping zone "${updated.zoneName}"`,
    beforeData: { isActive: existing.isActive },
    afterData: { isActive: updated.isActive },
  });

  return updated;
};

const deleteShippingZone = async (id, actorId) => {
  const existing = await repo.findZoneById(id);
  if (!existing) throw new AppError('Shipping zone not found', 404);
  await repo.deleteZone(id);

  await auditLogService.record({
    actorId,
    action: 'SHIPPING_ZONE_DELETED',
    module: 'Settings',
    entityType: 'ShippingZone',
    entityId: id,
    description: `Deleted shipping zone "${existing.zoneName}"`,
    beforeData: existing,
  });
};

const listShippingMethods = () => repo.listMethods();

const createShippingMethod = async (payload, actorId) => {
  const created = await repo.createMethod(payload);
  await auditLogService.record({
    actorId,
    action: 'SHIPPING_METHOD_CREATED',
    module: 'Settings',
    entityType: 'ShippingMethod',
    entityId: created.id,
    description: `Created shipping method "${created.name}"`,
    afterData: created,
  });
  return created;
};

const updateShippingMethod = async (id, payload, actorId) => {
  const existing = await repo.findMethodById(id);
  if (!existing) throw new AppError('Shipping method not found', 404);
  const updated = await repo.updateMethod(id, payload);
  await auditLogService.record({
    actorId,
    action: 'SHIPPING_METHOD_UPDATED',
    module: 'Settings',
    entityType: 'ShippingMethod',
    entityId: updated.id,
    description: `Updated shipping method "${updated.name}"`,
    beforeData: existing,
    afterData: updated,
    useDiff: true,
  });
  return updated;
};

const formatCourier = (c) => {
  const secrets = c.encryptedSecrets ? decryptSecrets(c.encryptedSecrets) : {};
  return {
    id: c.id,
    code: c.code,
    name: c.name,
    isEnabled: c.isEnabled,
    mode: c.mode,
    status: c.status,
    publicConfig: c.publicConfig || {},
    supportedServices: c.supportedServices || [],
    hasApiPassword: Boolean(secrets.password || secrets.apiToken),
    apiSecretMask: secrets.password
      ? maskSecret(secrets.password)
      : secrets.apiToken
        ? maskSecret(secrets.apiToken)
        : '',
    lastCheckedAt: c.lastCheckedAt,
    updatedAt: c.updatedAt,
  };
};

const listCourierPartners = async () => {
  const rows = await repo.listCouriers();
  return rows.map(formatCourier);
};

const updateCourierPartner = async (id, payload, actorId) => {
  const existing = await repo.findCourierByIdOrCode(id);
  if (!existing) throw new AppError('Courier partner not found', 404);

  const existingSecrets = existing.encryptedSecrets ? decryptSecrets(existing.encryptedSecrets) : {};
  const nextSecrets = { ...existingSecrets };
  if (typeof payload.password === 'string' && payload.password.trim() && !payload.password.startsWith('••••')) {
    nextSecrets.password = payload.password.trim();
  }
  if (typeof payload.apiToken === 'string' && payload.apiToken.trim() && !payload.apiToken.startsWith('••••')) {
    nextSecrets.apiToken = payload.apiToken.trim();
  }

  const nextPublic = { ...(existing.publicConfig || {}), ...(payload.publicConfig || {}) };
  const hasCreds = Boolean((nextPublic.email || nextPublic.clientId) && (nextSecrets.password || nextSecrets.apiToken));
  const nextStatus = hasCreds ? 'CONFIGURED' : 'NOT_CONFIGURED';

  const updated = await repo.updateCourier(existing.id, {
    ...(typeof payload.isEnabled === 'boolean' ? { isEnabled: payload.isEnabled } : {}),
    ...(payload.mode ? { mode: payload.mode } : {}),
    ...(payload.supportedServices ? { supportedServices: payload.supportedServices } : {}),
    publicConfig: nextPublic,
    encryptedSecrets: encryptSecrets(nextSecrets),
    status: nextStatus,
  });

  await auditLogService.record({
    actorId,
    action: 'COURIER_PARTNER_UPDATED',
    module: 'Settings',
    entityType: 'CourierPartner',
    entityId: updated.id,
    description: `Updated courier partner "${updated.name}"`,
    afterData: { code: updated.code, isEnabled: updated.isEnabled, mode: updated.mode, status: updated.status },
  });

  return formatCourier(updated);
};

const calculateShipping = async ({ pincode, state, cartValue = 0, weight = 0, methodCode = 'STANDARD' }) => {
  const activeZones = await repo.findActiveZonesWithPincodes();
  const fullZones = await Promise.all(activeZones.map((z) => repo.findZoneById(z.id)));
  const cleanPin = pincode ? String(pincode).trim() : '';

  let matchedZone = null;
  if (cleanPin) {
    matchedZone = fullZones
      .filter((z) => z && z.pincodes.includes(cleanPin))
      .sort((a, b) => b.priority - a.priority)[0] || null;
  }
  if (!matchedZone && state) {
    matchedZone = fullZones
      .filter((z) => z && z.state && z.state.toLowerCase() === String(state).toLowerCase())
      .sort((a, b) => b.priority - a.priority)[0] || null;
  }

  const method = methodCode ? await repo.findMethodByCode(methodCode) : null;
  if (method && !method.isActive) {
    throw new AppError(`Shipping method "${method.name}" is currently disabled`, 400);
  }

  if (matchedZone?.maxOrderWeight && Number(weight) > Number(matchedZone.maxOrderWeight)) {
    throw new AppError(`Order weight exceeds max weight (${matchedZone.maxOrderWeight} kg) for zone ${matchedZone.zoneName}`, 400);
  }

  const subtotal = Number(cartValue || 0);
  let shippingCharge = matchedZone
    ? Number(matchedZone.shippingCharge || 0)
    : method
      ? Number(method.charge || 0)
      : 49;

  if (method && method.code === 'EXPRESS' && matchedZone) {
    shippingCharge = Number((shippingCharge + Number(method.charge || 0)).toFixed(2));
  }
  if (method && (method.code === 'FREE_SHIPPING' || method.code === 'STORE_PICKUP')) {
    shippingCharge = 0;
  }
  if (matchedZone?.freeShippingThreshold && subtotal >= Number(matchedZone.freeShippingThreshold)) {
    shippingCharge = 0;
  }

  return {
    shippingCharge: Number(shippingCharge.toFixed(2)),
    matchedZone: matchedZone
      ? {
          id: matchedZone.id,
          zoneName: matchedZone.zoneName,
          estimatedDays: matchedZone.estimatedDays,
          freeShippingThreshold: matchedZone.freeShippingThreshold ? Number(matchedZone.freeShippingThreshold) : null,
        }
      : null,
    method: method ? { code: method.code, name: method.name, estimatedDeliveryTime: method.estimatedDeliveryTime } : null,
  };
};

module.exports = {
  listShippingZones,
  getShippingZone,
  createShippingZone,
  updateShippingZone,
  toggleShippingZoneStatus,
  deleteShippingZone,
  listShippingMethods,
  createShippingMethod,
  updateShippingMethod,
  listCourierPartners,
  updateCourierPartner,
  calculateShipping,
};
