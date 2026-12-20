const normalizeEmail = (email) => {
  if (email === undefined || email === null) return null;
  const trimmed = String(email).trim().toLowerCase();
  return trimmed || null;
};

const normalizePhone = (phone) => {
  if (phone === undefined || phone === null) return null;
  const raw = String(phone).trim();
  if (!raw) return null;
  // Preserve placeholder synthetic codes if any exist in legacy rows
  if (raw.startsWith('CUST-')) return raw;

  const digits = raw.replace(/\D/g, '');
  if (!digits) return null;

  // Normalize Indian 10-digit numbers (with optional leading 0 or 91)
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  return raw.startsWith('+') ? `+${digits}` : digits;
};

const isEmailIdentifier = (value) => String(value || '').includes('@');

module.exports = {
  normalizeEmail,
  normalizePhone,
  isEmailIdentifier,
};
