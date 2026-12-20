const net = require('net');
const tls = require('tls');
const { S3Client, HeadBucketCommand } = require('@aws-sdk/client-s3');
const config = require('../../../common/config/environment');
const AppError = require('../../../common/utils/appError');
const repo = require('../repositories/integrations.repository');
const {
  INTEGRATION_CATEGORIES,
  INTEGRATION_PROVIDERS,
  PROVIDER_MAP,
} = require('../constants/integrations.constants');
const { encryptSecrets, decryptSecrets, maskSecret } = require('../utils/secretCrypto');

const getEnvFallback = (provider) => {
  if (provider === 'aws_s3' && (config.aws.bucket || config.aws.accessKeyId)) {
    return {
      publicConfig: {
        bucket: config.aws.bucket || '',
        region: config.aws.region || 'ap-south-1',
        accessMode: 'public',
        publicUrl: config.aws.publicUrl || '',
      },
      secrets: {
        accessKeyId: config.aws.accessKeyId || '',
        secretAccessKey: config.aws.secretAccessKey || '',
      },
    };
  }
  if (provider === 'firebase_fcm' && config.firebaseServiceAccountJson) {
    try {
      const parsed = JSON.parse(config.firebaseServiceAccountJson);
      return {
        publicConfig: { projectId: parsed.project_id || '' },
        secrets: { serviceAccountJson: config.firebaseServiceAccountJson },
      };
    } catch {
      return null;
    }
  }
  return null;
};

const formatIntegrationView = (meta, dbRow) => {
  const envFallback = !dbRow ? getEnvFallback(meta.provider) : null;
  const publicConfig = (dbRow && dbRow.publicConfig) || (envFallback && envFallback.publicConfig) || {};
  const secrets = dbRow && dbRow.encryptedSecrets
    ? decryptSecrets(dbRow.encryptedSecrets)
    : (envFallback && envFallback.secrets) || {};

  const secretMasks = {};
  const hasSecrets = {};
  for (const field of meta.fields) {
    if (field.secret) {
      const rawVal = secrets[field.key];
      const present = typeof rawVal === 'string' && rawVal.trim().length > 0;
      hasSecrets[field.key] = present;
      secretMasks[field.key] = present ? maskSecret(rawVal) : '';
    }
  }

  let status = dbRow ? dbRow.status : 'NOT_CONFIGURED';
  if (!dbRow && envFallback) {
    status = 'DISCONNECTED';
  }
  if (dbRow && !dbRow.isEnabled && status !== 'NOT_CONFIGURED') {
    status = 'DISABLED';
  }

  return {
    provider: meta.provider,
    category: meta.category,
    displayName: meta.displayName,
    description: meta.description,
    supportsEnvironment: meta.supportsEnvironment,
    fields: meta.fields,
    environment: dbRow ? dbRow.environment : 'test',
    isEnabled: dbRow ? dbRow.isEnabled : Boolean(envFallback),
    status,
    source: dbRow ? 'database' : envFallback ? 'environment' : 'none',
    publicConfig,
    secretMasks,
    hasSecrets,
    lastCheckedAt: dbRow ? dbRow.lastCheckedAt : null,
    lastSuccessAt: dbRow ? dbRow.lastSuccessAt : null,
    lastError: dbRow ? dbRow.lastError : null,
    updatedAt: dbRow ? dbRow.updatedAt : null,
  };
};

const listIntegrations = async () => {
  const rows = await repo.findAllConfigs();
  const rowMap = Object.fromEntries(rows.map((r) => [r.provider, r]));

  const items = INTEGRATION_PROVIDERS.map((meta) => formatIntegrationView(meta, rowMap[meta.provider]));
  return {
    categories: INTEGRATION_CATEGORIES,
    items,
  };
};

const getIntegration = async (provider) => {
  const meta = PROVIDER_MAP[provider];
  if (!meta) throw new AppError(`Unknown integration provider: ${provider}`, 404);

  const [row, auditLogs] = await Promise.all([
    repo.findByProvider(provider),
    repo.findProviderAuditLogs(provider, 10),
  ]);

  return {
    ...formatIntegrationView(meta, row),
    auditLogs,
  };
};

const configureIntegration = async (provider, payload, actorId) => {
  const meta = PROVIDER_MAP[provider];
  if (!meta) throw new AppError(`Unknown integration provider: ${provider}`, 404);

  const existing = await repo.findByProvider(provider);
  const envFallback = !existing ? getEnvFallback(provider) : null;
  const existingPublic = (existing && existing.publicConfig) || (envFallback && envFallback.publicConfig) || {};
  const existingSecrets = existing && existing.encryptedSecrets
    ? decryptSecrets(existing.encryptedSecrets)
    : (envFallback && envFallback.secrets) || {};

  const nextPublic = { ...existingPublic };
  const nextSecrets = { ...existingSecrets };
  const input = payload.config || {};

  for (const field of meta.fields) {
    const incoming = input[field.key];
    if (field.secret) {
      if (typeof incoming === 'string' && incoming.trim().length > 0 && !incoming.startsWith('••••')) {
        nextSecrets[field.key] = incoming.trim();
      }
      if (field.required && !nextSecrets[field.key]) {
        throw new AppError(`${field.label} is required`, 400);
      }
    } else {
      if (incoming !== undefined && incoming !== null) {
        nextPublic[field.key] = typeof incoming === 'string' ? incoming.trim() : incoming;
      }
      if (field.required && (nextPublic[field.key] === undefined || nextPublic[field.key] === '')) {
        throw new AppError(`${field.label} is required`, 400);
      }
    }
  }

  if (provider === 'firebase_fcm' && nextSecrets.serviceAccountJson) {
    try {
      const parsed = JSON.parse(nextSecrets.serviceAccountJson);
      if (!parsed.client_email || !parsed.private_key) {
        throw new Error('Missing client_email or private_key');
      }
    } catch (err) {
      throw new AppError(`Invalid Firebase Service Account JSON: ${err.message}`, 400);
    }
  }

  if (provider === 'smtp' && nextPublic.port !== undefined) {
    const portNum = Number(nextPublic.port);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      throw new AppError('SMTP Port must be a valid port between 1 and 65535', 400);
    }
    nextPublic.port = portNum;
  }

  const isEnabled = typeof payload.isEnabled === 'boolean' ? payload.isEnabled : existing ? existing.isEnabled : true;
  const environment = payload.environment || (existing && existing.environment) || 'test';
  const nextStatus = isEnabled ? (existing?.status === 'CONNECTED' ? 'CONNECTED' : 'DISCONNECTED') : 'DISABLED';

  const saved = await repo.upsertConfig(provider, {
    category: meta.category,
    displayName: meta.displayName,
    environment,
    isEnabled,
    status: nextStatus,
    publicConfig: nextPublic,
    encryptedSecrets: encryptSecrets(nextSecrets),
    lastError: null,
    updatedById: actorId || null,
  });

  await repo.recordAudit({
    actorId,
    action: 'INTEGRATION_CONFIGURED',
    metadata: {
      provider,
      environment,
      isEnabled,
      updatedFields: Object.keys(input),
    },
  });

  return formatIntegrationView(meta, saved);
};

const testSmtpConnection = ({ host, port, encryption }) =>
  new Promise((resolve, reject) => {
    const timeoutMs = 6000;
    const portNum = Number(port) || 587;
    const onConnect = (socket) => {
      socket.setTimeout(timeoutMs);
      socket.once('data', (chunk) => {
        const text = chunk.toString('utf8');
        socket.end();
        if (text.startsWith('220')) {
          resolve({ ok: true, detail: `SMTP banner received on ${host}:${portNum}` });
        } else {
          reject(new Error(`Unexpected SMTP response: ${text.slice(0, 80)}`));
        }
      });
    };

    const socket =
      encryption === 'SSL' || portNum === 465
        ? tls.connect({ host, port: portNum, rejectUnauthorized: false }, () => onConnect(socket))
        : net.createConnection({ host, port: portNum }, () => onConnect(socket));

    socket.setTimeout(timeoutMs);
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`Connection timed out after ${timeoutMs}ms to ${host}:${portNum}`));
    });
    socket.on('error', (err) => {
      reject(new Error(`SMTP connection failed: ${err.message}`));
    });
  });

const runProviderHealthCheck = async (provider, publicConfig, secrets) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    switch (provider) {
      case 'razorpay': {
        const auth = Buffer.from(`${publicConfig.keyId}:${secrets.secretKey}`).toString('base64');
        const res = await fetch('https://api.razorpay.com/v1/orders?count=1', {
          headers: { Authorization: `Basic ${auth}` },
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.error?.description || `Razorpay API returned HTTP ${res.status}`);
        }
        return { message: 'Razorpay credentials verified against live API' };
      }
      case 'shiprocket': {
        const res = await fetch('https://apiv2.shiprocket.in/v1/external/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: publicConfig.email, password: secrets.password }),
          signal: controller.signal,
        });
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.message || `Shiprocket auth failed (HTTP ${res.status})`);
        }
        return { message: 'Shiprocket API authentication succeeded' };
      }
      case 'aws_s3': {
        const client = new S3Client({
          region: publicConfig.region || 'ap-south-1',
          credentials: {
            accessKeyId: secrets.accessKeyId,
            secretAccessKey: secrets.secretAccessKey,
          },
        });
        await client.send(new HeadBucketCommand({ Bucket: publicConfig.bucket }));
        return { message: `S3 bucket "${publicConfig.bucket}" is reachable` };
      }
      case 'cloudinary': {
        const auth = Buffer.from(`${publicConfig.apiKey}:${secrets.apiSecret}`).toString('base64');
        const res = await fetch(
          `https://api.cloudinary.com/v1_1/${encodeURIComponent(publicConfig.cloudName)}/resources/image?max_results=1`,
          { headers: { Authorization: `Basic ${auth}` }, signal: controller.signal }
        );
        if (!res.ok) {
          throw new Error(`Cloudinary API returned HTTP ${res.status}`);
        }
        return { message: `Cloudinary cloud "${publicConfig.cloudName}" verified` };
      }
      case 'firebase_fcm': {
        const parsed = JSON.parse(secrets.serviceAccountJson);
        if (!parsed.project_id || !parsed.client_email || !parsed.private_key) {
          throw new Error('Service account JSON missing required fields');
        }
        return { message: `Firebase service account verified for project "${parsed.project_id}"` };
      }
      case 'smtp': {
        const result = await testSmtpConnection({
          host: publicConfig.host,
          port: publicConfig.port,
          encryption: publicConfig.encryption,
        });
        return { message: result.detail };
      }
      case 'google_analytics': {
        if (!/^G-[A-Z0-9]+$/i.test(publicConfig.measurementId || '')) {
          throw new Error('Measurement ID must match GA4 format (G-XXXXXXXXXX)');
        }
        if (secrets.apiSecret) {
          const url = `https://www.google-analytics.com/debug/mp/collect?measurement_id=${encodeURIComponent(
            publicConfig.measurementId
          )}&api_secret=${encodeURIComponent(secrets.apiSecret)}`;
          const res = await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id: 'hopkid-health-check', events: [{ name: 'health_check' }] }),
            signal: controller.signal,
          });
          if (!res.ok) throw new Error(`GA4 validation returned HTTP ${res.status}`);
        }
        return { message: `GA4 Measurement ID "${publicConfig.measurementId}" verified` };
      }
      case 'meta': {
        const res = await fetch(
          `https://graph.facebook.com/v19.0/me?access_token=${encodeURIComponent(secrets.accessToken)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.error?.message || `Meta Graph API returned HTTP ${res.status}`);
        }
        return { message: 'Meta Graph API access token verified' };
      }
      case 'whatsapp': {
        const res = await fetch(
          `https://graph.facebook.com/v19.0/${encodeURIComponent(publicConfig.phoneNumberId)}?access_token=${encodeURIComponent(
            secrets.accessToken
          )}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body?.error?.message || `WhatsApp Cloud API returned HTTP ${res.status}`);
        }
        return { message: 'WhatsApp Business phone number verified' };
      }
      case 'openai': {
        const res = await fetch('https://api.openai.com/v1/models', {
          headers: { Authorization: `Bearer ${secrets.apiKey}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`OpenAI API returned HTTP ${res.status}`);
        return { message: 'OpenAI API key verified' };
      }
      case 'gemini': {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(secrets.apiKey)}`,
          { signal: controller.signal }
        );
        if (!res.ok) throw new Error(`Google Gemini API returned HTTP ${res.status}`);
        return { message: 'Google Gemini API key verified' };
      }
      default:
        throw new Error(`No health check handler for ${provider}`);
    }
  } finally {
    clearTimeout(timer);
  }
};

const testIntegration = async (provider, actorId) => {
  const meta = PROVIDER_MAP[provider];
  if (!meta) throw new AppError(`Unknown integration provider: ${provider}`, 404);

  const existing = await repo.findByProvider(provider);
  const envFallback = !existing ? getEnvFallback(provider) : null;
  if (!existing && !envFallback) {
    throw new AppError(`${meta.displayName} is not configured yet`, 400);
  }

  const publicConfig = (existing && existing.publicConfig) || (envFallback && envFallback.publicConfig) || {};
  const secrets =
    existing && existing.encryptedSecrets
      ? decryptSecrets(existing.encryptedSecrets)
      : (envFallback && envFallback.secrets) || {};

  const now = new Date();
  try {
    const check = await runProviderHealthCheck(provider, publicConfig, secrets);
    const saved = await repo.upsertConfig(provider, {
      category: meta.category,
      displayName: meta.displayName,
      environment: existing ? existing.environment : 'test',
      isEnabled: existing ? existing.isEnabled : true,
      status: existing && !existing.isEnabled ? 'DISABLED' : 'CONNECTED',
      publicConfig,
      encryptedSecrets: existing ? existing.encryptedSecrets : encryptSecrets(secrets),
      lastCheckedAt: now,
      lastSuccessAt: now,
      lastError: null,
      updatedById: actorId || null,
    });

    await repo.recordAudit({
      actorId,
      action: 'INTEGRATION_TESTED',
      metadata: { provider, result: 'SUCCESS', message: check.message },
    });

    return {
      ok: true,
      message: check.message,
      integration: formatIntegrationView(meta, saved),
    };
  } catch (err) {
    const errorMessage = err instanceof Error ? err.message : 'Connection test failed';
    const saved = await repo.upsertConfig(provider, {
      category: meta.category,
      displayName: meta.displayName,
      environment: existing ? existing.environment : 'test',
      isEnabled: existing ? existing.isEnabled : true,
      status: 'ERROR',
      publicConfig,
      encryptedSecrets: existing ? existing.encryptedSecrets : encryptSecrets(secrets),
      lastCheckedAt: now,
      lastError: errorMessage,
      updatedById: actorId || null,
    });

    await repo.recordAudit({
      actorId,
      action: 'INTEGRATION_TESTED',
      metadata: { provider, result: 'FAILED', error: errorMessage },
    });

    return {
      ok: false,
      message: errorMessage,
      integration: formatIntegrationView(meta, saved),
    };
  }
};

const toggleIntegrationStatus = async (provider, isEnabled, actorId) => {
  const meta = PROVIDER_MAP[provider];
  if (!meta) throw new AppError(`Unknown integration provider: ${provider}`, 404);

  const existing = await repo.findByProvider(provider);
  const envFallback = !existing ? getEnvFallback(provider) : null;
  if (!existing && !envFallback) {
    throw new AppError(`Configure ${meta.displayName} before enabling or disabling it`, 400);
  }

  const nextStatus = isEnabled ? 'DISCONNECTED' : 'DISABLED';
  const saved = await repo.upsertConfig(provider, {
    category: meta.category,
    displayName: meta.displayName,
    environment: existing ? existing.environment : 'test',
    isEnabled,
    status: nextStatus,
    publicConfig: (existing && existing.publicConfig) || (envFallback && envFallback.publicConfig) || {},
    encryptedSecrets: existing ? existing.encryptedSecrets : encryptSecrets((envFallback && envFallback.secrets) || {}),
    updatedById: actorId || null,
  });

  await repo.recordAudit({
    actorId,
    action: 'INTEGRATION_STATUS_CHANGED',
    metadata: { provider, isEnabled },
  });

  return formatIntegrationView(meta, saved);
};

module.exports = {
  listIntegrations,
  getIntegration,
  configureIntegration,
  testIntegration,
  toggleIntegrationStatus,
};
