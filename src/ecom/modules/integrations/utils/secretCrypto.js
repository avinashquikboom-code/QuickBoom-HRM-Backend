const crypto = require('crypto');
const config = require('../../../common/config/environment');

const getEncryptionKey = () => {
  const raw = process.env.INTEGRATION_ENCRYPTION_KEY || config.jwt.accessSecret || 'hopkid_default_secret_key';
  return crypto.createHash('sha256').update(String(raw)).digest();
};

const encryptSecrets = (obj) => {
  const json = JSON.stringify(obj || {});
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
};

const decryptSecrets = (payload) => {
  if (!payload || typeof payload !== 'string') return {};
  try {
    const [ivHex, tagHex, dataHex] = payload.split(':');
    if (!ivHex || !tagHex || !dataHex) return {};
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(decrypted.toString('utf8'));
  } catch {
    return {};
  }
};

const maskSecret = (value) => {
  if (!value || typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.length <= 4) return '••••';
  return `••••${trimmed.slice(-4)}`;
};

module.exports = {
  encryptSecrets,
  decryptSecrets,
  maskSecret,
};
