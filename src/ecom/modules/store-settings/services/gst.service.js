const auditLogService = require('../../../common/audit/auditLog.service');
const repo = require('../repositories/payments.repository');
const { INDIAN_STATE_CODES } = require('../constants/store-settings.constants');

const getGstSettings = async () => {
  const config = await repo.getOrCreateGstConfig();
  return {
    ...config,
    stateCodes: INDIAN_STATE_CODES,
  };
};

const updateGstSettings = async (payload, actorId) => {
  const before = await repo.getOrCreateGstConfig();
  const updated = await repo.upsertGstConfig(payload);

  await auditLogService.record({
    actorId,
    action: 'GST_SETTINGS_UPDATED',
    module: 'Settings',
    entityType: 'GstConfig',
    entityId: 'default',
    description: `Updated GST & Invoice Settings (GST ${updated.enableGst ? 'enabled' : 'disabled'})`,
    beforeData: before,
    afterData: updated,
    useDiff: true,
  });

  return {
    ...updated,
    stateCodes: INDIAN_STATE_CODES,
  };
};

const calculateTaxForOrder = async ({ items, destinationStateCode }) => {
  const gst = await repo.getOrCreateGstConfig();
  if (!gst.enableGst) {
    return {
      taxTotal: 0,
      taxBreakdown: { type: 'NONE', cgst: 0, sgst: 0, igst: 0, pricingMode: gst.pricingMode },
      itemTaxes: items.map(() => 0),
    };
  }

  const isIntraState =
    !destinationStateCode || String(destinationStateCode) === String(gst.stateCode);

  let totalTax = 0;
  const itemTaxes = items.map((item) => {
    const rate = Number(item.taxRate || 0);
    if (rate <= 0) return 0;
    const lineAmount = Number(item.lineSubtotal || 0);
    let taxAmount = 0;
    if (gst.pricingMode === 'TAX_INCLUSIVE') {
      taxAmount = Number((lineAmount - lineAmount / (1 + rate / 100)).toFixed(2));
    } else {
      taxAmount = Number(((lineAmount * rate) / 100).toFixed(2));
    }
    totalTax += taxAmount;
    return taxAmount;
  });

  const roundedTotal = Number(totalTax.toFixed(2));
  const half = Number((roundedTotal / 2).toFixed(2));

  return {
    taxTotal: gst.pricingMode === 'TAX_INCLUSIVE' ? 0 : roundedTotal,
    taxAmountIncluded: gst.pricingMode === 'TAX_INCLUSIVE' ? roundedTotal : 0,
    taxBreakdown: isIntraState
      ? { type: 'CGST_SGST', cgst: half, sgst: Number((roundedTotal - half).toFixed(2)), igst: 0, pricingMode: gst.pricingMode }
      : { type: 'IGST', cgst: 0, sgst: 0, igst: roundedTotal, pricingMode: gst.pricingMode },
    itemTaxes,
  };
};

const allocateNextInvoiceNumberTx = async (tx) => {
  let gst = await tx.gstConfig.findUnique({ where: { id: 'default' } });
  if (!gst) {
    gst = await tx.gstConfig.create({ data: { id: 'default' } });
  }
  const num = gst.nextInvoiceNumber || 1001;
  await tx.gstConfig.update({
    where: { id: 'default' },
    data: { nextInvoiceNumber: num + 1 },
  });
  const prefix = (gst.invoicePrefix || 'HK-INV').trim();
  return `${prefix}-${num}`;
};

module.exports = {
  getGstSettings,
  updateGstSettings,
  calculateTaxForOrder,
  allocateNextInvoiceNumberTx,
};
