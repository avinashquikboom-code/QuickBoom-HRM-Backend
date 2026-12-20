const repo = require('../repositories/reports.repository');

const getSalesSummary = async () => {
  const [totals, byChannel] = await repo.getSalesAggregates();
  return {
    totalOrders: totals._count.id,
    grossRevenue: totals._sum.grandTotal || 0,
    taxTotal: totals._sum.taxTotal || 0,
    discountTotal: totals._sum.discountTotal || 0,
    byChannel,
  };
};

const getInventorySummary = async () => {
  const rows = await repo.getInventorySnapshot();
  let totalUnits = 0;
  let totalCostValue = 0;
  let lowStockItems = 0;

  for (const r of rows) {
    totalUnits += r.quantityOnHand;
    totalCostValue += r.quantityOnHand * Number(r.variant.costPrice || 0);
    if (r.quantityOnHand <= r.lowStockThreshold) lowStockItems += 1;
  }

  return {
    skuRecords: rows.length,
    totalUnits,
    totalCostValue: Number(totalCostValue.toFixed(2)),
    lowStockItems,
  };
};

module.exports = { getSalesSummary, getInventorySummary };
