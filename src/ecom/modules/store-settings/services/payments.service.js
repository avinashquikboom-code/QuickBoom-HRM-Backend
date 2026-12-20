const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const { encryptSecrets, decryptSecrets, maskSecret } = require('../../../common/utils/secretCrypto');
const repo = require('../repositories/payments.repository');

const formatGateway = (gw) => {
  const secrets = gw.encryptedSecrets ? decryptSecrets(gw.encryptedSecrets) : {};
  return {
    id: gw.id,
    code: gw.code,
    name: gw.name,
    isEnabled: gw.isEnabled,
    mode: gw.mode,
    publicKey: gw.publicKey || '',
    status: gw.status,
    hasSecretKey: Boolean(secrets.secretKey),
    secretKeyMask: secrets.secretKey ? maskSecret(secrets.secretKey) : '',
    hasWebhookSecret: Boolean(secrets.webhookSecret),
    webhookSecretMask: secrets.webhookSecret ? maskSecret(secrets.webhookSecret) : '',
    lastCheckedAt: gw.lastCheckedAt,
    lastError: gw.lastError,
    updatedAt: gw.updatedAt,
  };
};

const getPaymentSettings = async () => {
  const [methods, gateways] = await Promise.all([
    repo.listPaymentMethods(),
    repo.listGateways(),
  ]);
  return {
    methods,
    gateways: gateways.map(formatGateway),
  };
};

const updatePaymentMethod = async (methodId, payload, actorId) => {
  const existing = await repo.findPaymentMethodById(methodId);
  if (!existing) throw new AppError('Payment method not found', 404);
  if (!existing.isSupported && payload.isEnabled) {
    throw new AppError(`${existing.displayName} is not supported yet`, 400);
  }

  const updated = await repo.updatePaymentMethod(methodId, payload);
  await auditLogService.record({
    actorId,
    action: 'PAYMENT_METHOD_UPDATED',
    module: 'Settings',
    entityType: 'PaymentMethodConfig',
    entityId: updated.id,
    description: `Updated payment method ${updated.displayName} (enabled: ${updated.isEnabled})`,
    beforeData: existing,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const updateGatewaySettings = async (payload, actorId) => {
  const { gatewayCode = 'razorpay', isEnabled, mode, publicKey, secretKey, webhookSecret } = payload;
  const gw = await repo.findGatewayByIdOrCode(gatewayCode);
  if (!gw) throw new AppError(`Payment gateway "${gatewayCode}" not found`, 404);

  const existingSecrets = gw.encryptedSecrets ? decryptSecrets(gw.encryptedSecrets) : {};
  const nextSecrets = { ...existingSecrets };
  if (typeof secretKey === 'string' && secretKey.trim() && !secretKey.startsWith('••••')) {
    nextSecrets.secretKey = secretKey.trim();
  }
  if (typeof webhookSecret === 'string' && webhookSecret.trim() && !webhookSecret.startsWith('••••')) {
    nextSecrets.webhookSecret = webhookSecret.trim();
  }

  const hasCredentials = Boolean((publicKey || gw.publicKey) && nextSecrets.secretKey);
  const nextStatus = hasCredentials ? (gw.status === 'CONNECTED' ? 'CONNECTED' : 'CONFIGURED') : 'NOT_CONFIGURED';

  const updated = await repo.updateGateway(gw.id, {
    ...(typeof isEnabled === 'boolean' ? { isEnabled } : {}),
    ...(mode ? { mode } : {}),
    ...(publicKey !== undefined ? { publicKey: publicKey.trim() } : {}),
    encryptedSecrets: encryptSecrets(nextSecrets),
    status: nextStatus,
    lastError: null,
  });

  await auditLogService.record({
    actorId,
    action: 'PAYMENT_GATEWAY_UPDATED',
    module: 'Settings',
    entityType: 'PaymentGatewayConfig',
    entityId: updated.id,
    description: `Updated ${updated.name} gateway configuration (${updated.mode} mode)`,
    afterData: { code: updated.code, mode: updated.mode, isEnabled: updated.isEnabled, status: updated.status },
  });

  return formatGateway(updated);
};

const testGateway = async (gatewayId, actorId) => {
  const gw = await repo.findGatewayByIdOrCode(gatewayId);
  if (!gw) throw new AppError('Payment gateway not found', 404);

  const secrets = gw.encryptedSecrets ? decryptSecrets(gw.encryptedSecrets) : {};
  if (!gw.publicKey || !secrets.secretKey) {
    throw new AppError(`Configure ${gw.name} public key and secret key before testing`, 400);
  }

  const now = new Date();
  if (gw.code === 'razorpay') {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const auth = Buffer.from(`${gw.publicKey}:${secrets.secretKey}`).toString('base64');
      const res = await fetch('https://api.razorpay.com/v1/orders?count=1', {
        headers: { Authorization: `Basic ${auth}` },
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error?.description || `Razorpay API returned HTTP ${res.status}`);
      }
      const updated = await repo.updateGateway(gw.id, {
        status: 'CONNECTED',
        lastCheckedAt: now,
        lastError: null,
      });
      await auditLogService.record({
        actorId,
        action: 'PAYMENT_GATEWAY_TESTED',
        module: 'Settings',
        entityType: 'PaymentGatewayConfig',
        entityId: gw.id,
        description: `Verified ${gw.name} credentials`,
      });
      return { ok: true, message: `${gw.name} credentials verified`, gateway: formatGateway(updated) };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gateway test failed';
      const updated = await repo.updateGateway(gw.id, {
        status: 'ERROR',
        lastCheckedAt: now,
        lastError: msg,
      });
      await auditLogService.record({
        actorId,
        action: 'PAYMENT_GATEWAY_TESTED',
        module: 'Settings',
        entityType: 'PaymentGatewayConfig',
        entityId: gw.id,
        description: `${gw.name} test failed: ${msg}`,
        status: 'FAILURE',
      });
      return { ok: false, message: msg, gateway: formatGateway(updated) };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new AppError(`Test handler not available for ${gw.code}`, 400);
};

module.exports = {
  getPaymentSettings,
  updatePaymentMethod,
  updateGatewaySettings,
  testGateway,
};
