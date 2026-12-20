const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const repo = require('../repositories/ecommerce.repository');
const { FREE_SHIPPING_THRESHOLD, FLAT_SHIPPING_FEE } = require('../constants/ecommerce.constants');

// Cross-module communication strictly via exported module services
const productsModule = require('../../products');
const inventoryModule = require('../../inventory');
const offersModule = require('../../offers');
const marketingModule = require('../../marketing');
const storeSettingsModule = require('../../store-settings');

const generateCode = (prefix) => `${prefix}-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;

const getStorefrontHome = async () => {
  const [banners, categories, featuredProducts, activeOffers] = await Promise.all([
    marketingModule.services.getBanners({}),
    productsModule.services.listActiveCategories(20),
    productsModule.services.listProducts({ limit: 12, page: 1 }),
    offersModule.services.listActiveOffers(10),
  ]);

  return {
    banners,
    categories,
    featuredProducts: featuredProducts.items,
    activeOffers,
  };
};

const getOrCreateCart = async (customerId) => {
  if (!customerId) throw new AppError('Customer profile required for cart', 400);
  let cart = await repo.findCartByCustomer(customerId);
  if (!cart) cart = await repo.createCart(customerId);
  const subtotal = (cart.items || []).reduce(
    (sum, item) => sum + Number(item.variant?.sellingPrice || 0) * item.quantity,
    0
  );
  return { ...cart, subtotal: Number(subtotal.toFixed(2)) };
};

const addCartItem = async (customerId, { variantId, quantity }) => {
  const cart = await getOrCreateCart(customerId);
  const variants = await productsModule.services.findActiveVariantsByIds([variantId]);
  if (!variants.length) throw new AppError('Product variant unavailable', 404);
  await repo.upsertCartItem(cart.id, variantId, quantity);
  return getOrCreateCart(customerId);
};

const updateCartItem = async (customerId, itemId, quantity) => {
  const cart = await getOrCreateCart(customerId);
  await repo.updateCartItemQty(itemId, cart.id, quantity);
  return getOrCreateCart(customerId);
};

const removeCartItem = async (customerId, itemId) => {
  const cart = await getOrCreateCart(customerId);
  await repo.deleteCartItem(itemId, cart.id);
  return getOrCreateCart(customerId);
};

const mergeCart = async (customerId, guestItems = []) => {
  const cart = await getOrCreateCart(customerId);
  if (!Array.isArray(guestItems) || guestItems.length === 0) {
    return cart;
  }

  // Deduplicate guest items by variantId
  const aggregated = new Map();
  for (const raw of guestItems) {
    if (!raw?.variantId) continue;
    const qty = Math.min(Math.max(Number(raw.quantity) || 1, 1), 99);
    aggregated.set(raw.variantId, Math.min((aggregated.get(raw.variantId) || 0) + qty, 99));
  }

  const variantIds = Array.from(aggregated.keys());
  if (variantIds.length === 0) return cart;

  const activeVariants = await productsModule.services.findActiveVariantsByIds(variantIds);
  const activeSet = new Set(activeVariants.map((v) => v.id));

  for (const variantId of variantIds) {
    if (!activeSet.has(variantId)) continue;
    await repo.upsertCartItem(cart.id, variantId, aggregated.get(variantId));
  }

  return getOrCreateCart(customerId);
};

const clearCart = async (customerId) => {
  const cart = await getOrCreateCart(customerId);
  await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
  return getOrCreateCart(customerId);
};

const createOrder = async ({ payload, user }) => {
  if (payload.idempotencyKey) {
    const existing = await repo.findOrderByIdempotency(payload.idempotencyKey);
    if (existing) return existing;
  }

  let warehouseId = payload.warehouseId || user.warehouseId;
  if (!warehouseId) {
    const main = await repo.findDefaultWarehouse();
    if (!main) throw new AppError('No active warehouse configured', 400);
    warehouseId = main.id;
  }

  let requestedItems = payload.items;
  if (!requestedItems || requestedItems.length === 0) {
    if (!user.customerId) throw new AppError('Order items are required', 400);
    const cart = await repo.findCartByCustomer(user.customerId);
    if (!cart || cart.items.length === 0) throw new AppError('Cart is empty', 400);
    requestedItems = cart.items.map((ci) => ({ variantId: ci.variantId, quantity: ci.quantity }));
  }

  const variants = await productsModule.services.findActiveVariantsByIds(requestedItems.map((i) => i.variantId));
  const variantMap = new Map(variants.map((v) => [v.id, v]));

  let subtotal = 0;
  let taxTotal = 0;
  const preparedItems = requestedItems.map((item) => {
    const variant = variantMap.get(item.variantId);
    if (!variant) throw new AppError(`Variant ${item.variantId} not found or inactive`, 404);
    const unitPrice = Number(variant.sellingPrice);
    const lineSubtotal = unitPrice * item.quantity;
    const taxAmount = Number(((lineSubtotal * Number(variant.product.taxRate || 0)) / 100).toFixed(2));
    subtotal += lineSubtotal;
    taxTotal += taxAmount;

    return {
      variantId: variant.id,
      productId: variant.productId,
      categoryId: variant.product.categoryId,
      productName: `${variant.product.name} (${variant.title})`,
      sku: variant.sku,
      quantity: item.quantity,
      unitPrice,
      lineSubtotal,
      taxAmount,
    };
  });

  const { appliedOffer, discountTotal, freeShipping } = await offersModule.services.evaluateOffer({
    couponCode: payload.couponCode,
    items: preparedItems,
    subtotal,
    customerId: user.customerId,
  });

  const taxResult = await storeSettingsModule.services.calculateTaxForOrder({
    items: preparedItems.map((pi, idx) => ({
      lineSubtotal: pi.lineSubtotal,
      taxRate: variants.find((v) => v.id === pi.variantId)?.product?.taxRate || 0,
      index: idx,
    })),
    destinationStateCode: payload.shippingAddress?.stateCode,
  });
  taxTotal = taxResult.taxTotal;

  let shippingTotal =
    payload.channel === 'POS' || freeShipping || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : FLAT_SHIPPING_FEE;
  if (payload.channel !== 'POS' && !freeShipping && (payload.shippingAddress?.postalCode || payload.shippingAddress?.state)) {
    const calc = await storeSettingsModule.services
      .calculateShipping({
        pincode: payload.shippingAddress?.postalCode,
        state: payload.shippingAddress?.state,
        cartValue: subtotal,
        methodCode: payload.shippingMethodCode || 'STANDARD',
      })
      .catch(() => null);
    if (calc) shippingTotal = calc.shippingCharge;
  }

  const grandTotal = Number(Math.max(subtotal - discountTotal + taxTotal + shippingTotal, 0).toFixed(2));

  return prisma.$transaction(async (tx) => {
    const movementType = payload.channel === 'POS' ? 'SALE_POS' : 'SALE_ECOM';
    for (const item of preparedItems) {
      await inventoryModule.services.adjustStockTx(tx, {
        warehouseId,
        variantId: item.variantId,
        delta: -item.quantity,
        type: movementType,
        userId: user.id,
        referenceType: payload.channel === 'POS' ? 'POS_SALE' : 'ORDER',
        note: `Stock deducted for ${payload.channel} checkout`,
      });
    }

    const order = await tx.order.create({
      data: {
        orderNumber: generateCode('HK-ORD'),
        idempotencyKey: payload.idempotencyKey || null,
        channel: payload.channel,
        customerId: user.customerId || null,
        warehouseId,
        status: payload.channel === 'POS' ? 'CONFIRMED' : 'PENDING',
        paymentStatus: payload.channel === 'POS' ? 'PAID' : 'PENDING',
        subtotal: Number(subtotal.toFixed(2)),
        discountTotal,
        taxTotal: Number(taxTotal.toFixed(2)),
        shippingTotal,
        grandTotal,
        appliedOfferId: appliedOffer?.id || null,
        couponCode: appliedOffer?.code || null,
        shippingAddress: payload.shippingAddress || null,
        notes: payload.notes || null,
        items: {
          create: preparedItems.map((i) => ({
            variantId: i.variantId,
            productName: i.productName,
            sku: i.sku,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            discount: 0,
            taxAmount: i.taxAmount,
            lineTotal: Number((i.lineSubtotal + i.taxAmount).toFixed(2)),
          })),
        },
      },
      include: { items: true },
    });

    const invoiceNumber = await storeSettingsModule.services.allocateNextInvoiceNumberTx(tx);
    const invoice = await tx.invoice.create({
      data: {
        invoiceNumber,
        orderId: order.id,
        totalAmount: grandTotal,
        taxAmount: Number(taxTotal.toFixed(2)),
      },
    });

    if (appliedOffer) {
      await offersModule.services.incrementUsageTx(tx, appliedOffer.id);
    }

    if (user.customerId && (!payload.items || payload.items.length === 0)) {
      await tx.cartItem.deleteMany({ where: { cart: { customerId: user.customerId } } });
    }

    return { ...order, invoice };
  });
};

const listOrders = async ({ query, user }) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {
    ...(user.role === 'CUSTOMER' && user.customerId ? { customerId: user.customerId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.channel ? { channel: query.channel } : {}),
  };
  const { items, total } = await repo.listOrders({ where, skip, limit });
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getOrder = async (id, user) => {
  const order = await repo.findOrderById(id);
  if (!order) throw new AppError('Order not found', 404);
  if (user.role === 'CUSTOMER' && order.customerId !== user.customerId) {
    throw new AppError('Unauthorized to view this order', 403);
  }
  return order;
};

const cancelOrder = async (id, user) => {
  const order = await getOrder(id, user);
  if (['DELIVERED', 'CANCELLED', 'REFUNDED'].includes(order.status)) {
    throw new AppError(`Cannot cancel order in ${order.status} status`, 400);
  }

  return prisma.$transaction(async (tx) => {
    for (const item of order.items) {
      await inventoryModule.services.adjustStockTx(tx, {
        warehouseId: order.warehouseId,
        variantId: item.variantId,
        delta: item.quantity,
        type: 'RETURN',
        userId: user.id,
        referenceType: 'ORDER_CANCEL',
        referenceId: order.id,
        note: `Stock restored on order ${order.orderNumber} cancellation`,
      });
    }
    await offersModule.services.reverseRedemptionTx(tx, order.id);
    return tx.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' }, include: { items: true } });
  });
};

const updateOrderStatus = (id, status) => repo.updateOrderStatus(id, status);

module.exports = {
  getStorefrontHome,
  getOrCreateCart,
  addCartItem,
  updateCartItem,
  removeCartItem,
  mergeCart,
  clearCart,
  createOrder,
  listOrders,
  getOrder,
  cancelOrder,
  updateOrderStatus,
};
