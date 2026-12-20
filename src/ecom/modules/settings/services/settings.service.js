const repo = require('../repositories/settings.repository');
const auditLogService = require('../../../common/audit/auditLog.service');
const storeSettingsModule = require('../../store-settings');
const { FRONTEND_GROUP, DEFAULT_GROUP } = require('../constants/settings.constants');

const getPublicSettings = async () => {
  const [rawSettings, storeConfig, paymentSettings] = await Promise.all([
    repo.findByGroup(FRONTEND_GROUP),
    storeSettingsModule.services.getGeneralSettings(),
    storeSettingsModule.services.getPaymentSettings(),
  ]);
  return {
    settings: rawSettings,
    store: {
      storeName: storeConfig.storeName,
      logoUrl: storeConfig.logoUrl,
      faviconUrl: storeConfig.faviconUrl,
      currency: storeConfig.currency,
      currencySymbol: storeConfig.currencySymbol,
      timezone: storeConfig.timezone,
      storeStatus: storeConfig.storeStatus,
      maintenanceMode: storeConfig.maintenanceMode,
      allowCustomerRegistration: storeConfig.allowCustomerRegistration,
      enableGuestCheckout: storeConfig.enableGuestCheckout,
      ...(storeConfig.displayContactInfo
        ? {
            businessEmail: storeConfig.businessEmail,
            businessPhone: storeConfig.businessPhone,
          }
        : {}),
    },
    enabledPaymentMethods: (paymentSettings.methods || [])
      .filter((m) => m.isEnabled && m.isSupported)
      .map((m) => ({
        code: m.code,
        displayName: m.displayName,
        description: m.description,
        minOrderAmount: m.minOrderAmount,
        maxOrderAmount: m.maxOrderAmount,
      })),
  };
};
const saveSetting = async (key, { value, group }) => {
  const saved = await repo.upsertSetting(key, value, group || DEFAULT_GROUP);
  await auditLogService.record({
    action: 'SETTING_UPDATED',
    module: 'Settings',
    entityType: 'SystemSetting',
    entityId: key,
    description: `Updated setting "${key}" in group "${group || DEFAULT_GROUP}"`,
    afterData: saved,
  });
  return saved;
};

module.exports = { getPublicSettings, saveSetting };
