const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const customersService = require('../services/customers.service');

const list = asyncHandler(async (req, res) => {
  const { items, meta } = await customersService.listCustomers(req.query);
  return apiResponse.success(res, { message: 'Customers retrieved', data: items, meta });
});

const stats = asyncHandler(async (_req, res) => {
  const data = await customersService.getCustomerStats();
  return apiResponse.success(res, { message: 'Customer statistics retrieved', data });
});

const detail = asyncHandler(async (req, res) => {
  const data = await customersService.getCustomerById(req.params.id);
  return apiResponse.success(res, { message: 'Customer profile retrieved', data });
});

const update = asyncHandler(async (req, res) => {
  const data = await customersService.updateCustomer(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Customer updated', data });
});

const updateStatus = asyncHandler(async (req, res) => {
  const data = await customersService.updateCustomerStatus(req.params.id, req.body, req.user.id);
  return apiResponse.success(res, { message: 'Customer status updated', data });
});

const addresses = asyncHandler(async (req, res) => {
  const data = await customersService.getCustomerAddresses(req.params.id);
  return apiResponse.success(res, { message: 'Customer addresses retrieved', data });
});

const orders = asyncHandler(async (req, res) => {
  const { items, meta } = await customersService.getCustomerOrders(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Customer orders retrieved', data: items, meta });
});

const purchaseHistory = asyncHandler(async (req, res) => {
  const data = await customersService.getCustomerPurchaseHistory(req.params.id);
  return apiResponse.success(res, { message: 'Customer purchase history retrieved', data });
});

const loyalty = asyncHandler(async (req, res) => {
  const data = await customersService.getCustomerLoyalty(req.params.id);
  return apiResponse.success(res, { message: 'Customer loyalty summary retrieved', data });
});

const loyaltyTransactions = asyncHandler(async (req, res) => {
  const { items, meta } = await customersService.getCustomerLoyaltyTransactions(req.params.id, req.query);
  return apiResponse.success(res, { message: 'Customer loyalty transactions retrieved', data: items, meta });
});

const activity = asyncHandler(async (req, res) => {
  const data = await customersService.getCustomerActivity(req.params.id);
  return apiResponse.success(res, { message: 'Customer activity retrieved', data });
});

const exportCsv = asyncHandler(async (req, res) => {
  const csv = await customersService.exportCustomersCsv(req.query, req.user.id);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-customers.csv"');
  return res.status(200).send(csv);
});

const getMyProfile = asyncHandler(async (req, res) => {
  const data = await customersService.getMyProfile(req.user.id, req.user.customerId);
  return apiResponse.success(res, { message: 'Profile retrieved', data });
});

const updateMyProfile = asyncHandler(async (req, res) => {
  const data = await customersService.updateMyProfile(req.user.id, req.user.customerId, req.body);
  return apiResponse.success(res, { message: 'Profile updated', data });
});

const getMyLoyalty = asyncHandler(async (req, res) => {
  const data = await customersService.getMyLoyalty(req.user.customerId);
  return apiResponse.success(res, { message: 'Loyalty summary retrieved', data });
});

const listAddresses = asyncHandler(async (req, res) => {
  const data = await customersService.getMyAddresses(req.user.customerId);
  return apiResponse.success(res, { message: 'Addresses retrieved', data });
});

const createAddress = asyncHandler(async (req, res) => {
  const data = await customersService.addMyAddress(req.user.customerId, req.body);
  return apiResponse.created(res, { message: 'Address added', data });
});

const updateAddress = asyncHandler(async (req, res) => {
  const data = await customersService.updateMyAddress(req.user.customerId, req.params.addressId, req.body);
  return apiResponse.success(res, { message: 'Address updated', data });
});

const setDefaultAddress = asyncHandler(async (req, res) => {
  const data = await customersService.setDefaultMyAddress(req.user.customerId, req.params.addressId);
  return apiResponse.success(res, { message: 'Default address updated', data });
});

const deleteAddress = asyncHandler(async (req, res) => {
  await customersService.removeMyAddress(req.user.customerId, req.params.addressId);
  return apiResponse.success(res, { message: 'Address removed' });
});

module.exports = {
  list,
  stats,
  detail,
  update,
  updateStatus,
  addresses,
  orders,
  purchaseHistory,
  loyalty,
  loyaltyTransactions,
  activity,
  exportCsv,
  getMyProfile,
  updateMyProfile,
  getMyLoyalty,
  listAddresses,
  createAddress,
  updateAddress,
  setDefaultAddress,
  deleteAddress,
};
