const { getMessaging } = require('../../../../common/config/firebase');
const { prisma } = require('../../../../common/config/database');
const { decryptJson } = require('../../../../common/utils/secretCrypto');
const logger = require('../../../../common/utils/logger');

let nodemailer = null;
try {
  // Optional dependency: if nodemailer is installed, use it for SMTP delivery
  nodemailer = require('nodemailer');
} catch {
  nodemailer = null;
}

const getSmtpConfig = async () => {
  try {
    const cfg = await prisma.integrationConfig.findUnique({ where: { provider: 'smtp' } });
    if (cfg && cfg.isEnabled) {
      const secrets = cfg.encryptedSecrets ? decryptJson(cfg.encryptedSecrets) : {};
      const pub = cfg.publicConfig || {};
      if (pub.host && secrets.password) {
        return {
          host: pub.host,
          port: Number(pub.port || 587),
          secure: Number(pub.port) === 465,
          auth: { user: pub.username || pub.senderEmail, pass: secrets.password },
          from: pub.senderEmail || pub.username || 'no-reply@hopkid.in',
        };
      }
    }
  } catch (err) {
    logger.warn('Failed to load SMTP integration config', { error: err.message });
  }

  if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: Number(process.env.SMTP_PORT) === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
    };
  }
  return null;
};

const sendEmailMessage = async ({ to, subject, text, html }) => {
  if (!to) {
    return { ok: false, status: 'FAILED', failureReason: 'Recipient email is missing' };
  }
  const smtp = await getSmtpConfig();
  if (!smtp || !nodemailer) {
    return {
      ok: false,
      status: 'FAILED',
      failureReason: !smtp ? 'SMTP provider is not configured' : 'SMTP transport library unavailable',
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.auth,
    });
    const info = await transporter.sendMail({
      from: smtp.from,
      to,
      subject: subject || 'Hopkid Notification',
      text: text || '',
      html: html || undefined,
    });
    return {
      ok: true,
      status: 'SENT',
      providerMessageId: info.messageId || `smtp-${Date.now()}`,
    };
  } catch (err) {
    return {
      ok: false,
      status: 'FAILED',
      failureReason: err.message,
    };
  }
};

const sendPushMessages = async ({ tokens, title, body, imageUrl, data = {} }) => {
  if (!tokens || tokens.length === 0) {
    return { ok: false, results: [], failureReason: 'No active FCM device tokens found' };
  }
  const messaging = getMessaging();
  if (!messaging) {
    return {
      ok: false,
      results: tokens.map((t) => ({ token: t, ok: false, failureReason: 'Firebase FCM is not configured' })),
      failureReason: 'Firebase FCM is not configured',
    };
  }

  const stringData = Object.fromEntries(
    Object.entries(data || {}).map(([k, v]) => [k, String(v)])
  );

  // Batch up to 500 tokens per FCM multicast limit
  const results = [];
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    try {
      const response = await messaging.sendEachForMulticast({
        tokens: chunk,
        notification: {
          title: title || 'Hopkid',
          body: body || '',
          ...(imageUrl ? { imageUrl } : {}),
        },
        data: stringData,
      });

      for (let j = 0; j < response.responses.length; j += 1) {
        const r = response.responses[j];
        const token = chunk[j];
        if (r.success) {
          results.push({ token, ok: true, providerMessageId: r.messageId });
        } else {
          const code = r.error?.code || '';
          if (code.includes('registration-token-not-registered') || code.includes('invalid-registration-token')) {
            // Clean up invalid token
            await prisma.userSession.updateMany({ where: { fcmToken: token }, data: { fcmToken: null } }).catch(() => {});
          }
          results.push({ token, ok: false, failureReason: r.error?.message || 'FCM delivery failed' });
        }
      }
    } catch (err) {
      for (const token of chunk) {
        results.push({ token, ok: false, failureReason: err.message });
      }
    }
  }

  return {
    ok: results.some((r) => r.ok),
    results,
  };
};

module.exports = {
  sendEmailMessage,
  sendPushMessages,
};
