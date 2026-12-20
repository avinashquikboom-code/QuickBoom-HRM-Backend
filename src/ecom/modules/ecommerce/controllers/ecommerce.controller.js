const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const service = require('../services/ecommerce.service');
const productsModule = require('../../products');

const home = asyncHandler(async (_req, res) => {
  const data = await service.getStorefrontHome();
  return apiResponse.success(res, { message: 'Ecommerce home payload', data });
});

const listStorefrontProducts = asyncHandler(async (req, res) => {
  const { items, meta } = await productsModule.services.listProducts(req.query);
  return apiResponse.success(res, { message: 'Storefront products', data: items, meta });
});

const getStorefrontProduct = asyncHandler(async (req, res) => {
  const data = await productsModule.services.getProduct(req.params.idOrSlug);
  return apiResponse.success(res, { message: 'Storefront product details', data });
});

const getCart = asyncHandler(async (req, res) => {
  const data = await service.getOrCreateCart(req.user.customerId);
  return apiResponse.success(res, { message: 'Cart retrieved', data });
});

const addCartItem = asyncHandler(async (req, res) => {
  const data = await service.addCartItem(req.user.customerId, req.body);
  return apiResponse.success(res, { message: 'Item added to cart', data });
});

const updateCartItem = asyncHandler(async (req, res) => {
  const data = await service.updateCartItem(req.user.customerId, req.params.itemId, req.body.quantity);
  return apiResponse.success(res, { message: 'Cart item updated', data });
});

const removeCartItem = asyncHandler(async (req, res) => {
  const data = await service.removeCartItem(req.user.customerId, req.params.itemId);
  return apiResponse.success(res, { message: 'Cart item removed', data });
});

const mergeCart = asyncHandler(async (req, res) => {
  const data = await service.mergeCart(req.user.customerId, req.body.items);
  return apiResponse.success(res, { message: 'Cart merged', data });
});

const clearCart = asyncHandler(async (req, res) => {
  const data = await service.clearCart(req.user.customerId);
  return apiResponse.success(res, { message: 'Cart cleared', data });
});

const listOrders = asyncHandler(async (req, res) => {
  const { items, meta } = await service.listOrders({ query: req.query, user: req.user });
  return apiResponse.success(res, { message: 'Orders retrieved', data: items, meta });
});

const getOrder = asyncHandler(async (req, res) => {
  const data = await service.getOrder(req.params.id, req.user);
  return apiResponse.success(res, { message: 'Order retrieved', data });
});

const createOrder = asyncHandler(async (req, res) => {
  const data = await service.createOrder({ payload: req.body, user: req.user });
  return apiResponse.created(res, { message: 'Order placed successfully', data });
});

const cancelOrder = asyncHandler(async (req, res) => {
  const data = await service.cancelOrder(req.params.id, req.user);
  return apiResponse.success(res, { message: 'Order cancelled', data });
});

const updateOrderStatus = asyncHandler(async (req, res) => {
  const data = await service.updateOrderStatus(req.params.id, req.body.status);
  return apiResponse.success(res, { message: 'Order status updated', data });
});

module.exports = {
  home,
  listStorefrontProducts,
  getStorefrontProduct,
  getCart,
  addCartItem,
  updateCartItem,
  removeCartItem,
  mergeCart,
  clearCart,
  listOrders,
  getOrder,
  createOrder,
  cancelOrder,
  updateOrderStatus,
};
