const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/shipping.service');

const listZones = asyncHandler(async (req, res) => {
  const { items, stats, meta } = await service.listShippingZones(req.query);
  return apiResponse.success(res, {
    message: 'Shipping zones retrieved',
    data: { items, stats },
    meta,
  });
});

const getZone = asyncHandler(async (req, res) => {
  const data = await service.getShippingZone(req.params.id);
  return apiResponse.success(res, { message: 'Shipping zone retrieved', data });
});

const createZone = asyncHandler(async (req, res) => {
  const data = await service.createShippingZone(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Shipping zone created', data });
});

const updateZone = asyncHandler(async (req, res) => {
  const data = await service.updateShippingZone(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Shipping zone updated', data });
});

const toggleZoneStatus = asyncHandler(async (req, res) => {
  const data = await service.toggleShippingZoneStatus(req.params.id, req.body.isActive, req.user?.id);
  return apiResponse.success(res, { message: 'Shipping zone status updated', data });
});

const deleteZone = asyncHandler(async (req, res) => {
  await service.deleteShippingZone(req.params.id, req.user?.id);
  return apiResponse.success(res, { message: 'Shipping zone deleted' });
});

const listMethods = asyncHandler(async (_req, res) => {
  const data = await service.listShippingMethods();
  return apiResponse.success(res, { message: 'Shipping methods retrieved', data });
});

const createMethod = asyncHandler(async (req, res) => {
  const data = await service.createShippingMethod(req.body, req.user?.id);
  return apiResponse.created(res, { message: 'Shipping method created', data });
});

const updateMethod = asyncHandler(async (req, res) => {
  const data = await service.updateShippingMethod(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Shipping method updated', data });
});

const listCouriers = asyncHandler(async (_req, res) => {
  const data = await service.listCourierPartners();
  return apiResponse.success(res, { message: 'Courier partners retrieved', data });
});

const updateCourier = asyncHandler(async (req, res) => {
  const data = await service.updateCourierPartner(req.params.id, req.body, req.user?.id);
  return apiResponse.success(res, { message: 'Courier partner updated', data });
});

const calculate = asyncHandler(async (req, res) => {
  const data = await service.calculateShipping(req.body);
  return apiResponse.success(res, { message: 'Shipping charge calculated', data });
});

module.exports = {
  listZones,
  getZone,
  createZone,
  updateZone,
  toggleZoneStatus,
  deleteZone,
  listMethods,
  createMethod,
  updateMethod,
  listCouriers,
  updateCourier,
  calculate,
};
