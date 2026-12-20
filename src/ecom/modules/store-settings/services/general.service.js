const AppError = require('../../../common/utils/appError');
const auditLogService = require('../../../common/audit/auditLog.service');
const storageService = require('../../../common/services/storageService');
const repo = require('../repositories/general.repository');

const getGeneralSettings = () => repo.getOrCreateStoreConfig();

const updateGeneralSettings = async (payload, actorId) => {
  const before = await repo.getOrCreateStoreConfig();
  const updated = await repo.upsertStoreConfig({
    ...payload,
    updatedById: actorId || null,
  });

  await auditLogService.record({
    actorId,
    action: 'STORE_GENERAL_SETTINGS_UPDATED',
    module: 'Settings',
    entityType: 'StoreConfig',
    entityId: 'default',
    description: 'Updated Store General Settings',
    beforeData: before,
    afterData: updated,
    useDiff: true,
  });

  return updated;
};

const uploadStoreLogo = async (file, type = 'logo', actorId) => {
  if (!file) throw new AppError('Image file is required', 400);
  const allowed = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/x-icon', 'image/vnd.microsoft.icon']);
  if (!allowed.has(file.mimetype)) {
    throw new AppError('Invalid image format. Allowed: PNG, JPG, WEBP, ICO', 400);
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new AppError('Image file size must be 5MB or less', 400);
  }

  const uploaded = await storageService.uploadFile(file, 'store-branding');
  const field = type === 'favicon' ? 'faviconUrl' : 'logoUrl';
  const updated = await repo.upsertStoreConfig({
    [field]: uploaded.url,
    updatedById: actorId || null,
  });

  await auditLogService.record({
    actorId,
    action: 'STORE_BRANDING_UPDATED',
    module: 'Settings',
    entityType: 'StoreConfig',
    entityId: 'default',
    description: `Uploaded store ${type} (${uploaded.storage})`,
    afterData: { [field]: uploaded.url },
  });

  return { ...updated, upload: uploaded };
};

const removeStoreLogo = async (type = 'logo', actorId) => {
  const field = type === 'favicon' ? 'faviconUrl' : 'logoUrl';
  const updated = await repo.upsertStoreConfig({
    [field]: null,
    updatedById: actorId || null,
  });

  await auditLogService.record({
    actorId,
    action: 'STORE_BRANDING_REMOVED',
    module: 'Settings',
    entityType: 'StoreConfig',
    entityId: 'default',
    description: `Removed store ${type}`,
  });

  return updated;
};

module.exports = {
  getGeneralSettings,
  updateGeneralSettings,
  uploadStoreLogo,
  removeStoreLogo,
};
