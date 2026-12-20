const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../common/utils/pagination');
const auditLogService = require('../../../common/audit/auditLog.service');

const normalizeCode = (code) => (code ? String(code).trim().toUpperCase() : null);

const syncOfferStatuses = async () => {
  const now = new Date();
  await prisma.offer.updateMany({
    where: {
      status: 'SCHEDULED',
      startsAt: { lte: now },
      endsAt: { gt: now },
    },
    data: { status: 'ACTIVE', isActive: true },
  });
  await prisma.offer.updateMany({
    where: {
      status: { in: ['ACTIVE', 'SCHEDULED'] },
      endsAt: { lte: now },
    },
    data: { status: 'EXPIRED', isActive: false },
  });
};

const getCouponStats = async () => {
  await syncOfferStatuses();
  const [total, active, scheduled, expired, redemptionsAgg, offersWithLimit] = await Promise.all([
    prisma.offer.count({ where: { status: { not: 'ARCHIVED' } } }),
    prisma.offer.count({ where: { status: 'ACTIVE', isActive: true } }),
    prisma.offer.count({ where: { status: 'SCHEDULED' } }),
    prisma.offer.count({ where: { status: 'EXPIRED' } }),
    prisma.couponRedemption.aggregate({
      where: { status: 'APPLIED' },
      _count: { id: true },
      _sum: { discountAmount: true },
    }),
    prisma.offer.findMany({
      where: { usageLimit: { not: null }, status: 'ACTIVE' },
      select: { usedCount: true, usageLimit: true },
    }),
  ]);

  const nearUsageLimitCount = offersWithLimit.filter(
    (o) => o.usageLimit && o.usedCount / o.usageLimit >= 0.8
  ).length;

  return {
    totalCoupons: total,
    activeCoupons: active,
    scheduledCoupons: scheduled,
    expiredCoupons: expired,
    totalRedemptions: redemptionsAgg._count.id || 0,
    totalDiscountGiven: Number(Number(redemptionsAgg._sum.discountAmount || 0).toFixed(2)),
    nearUsageLimitCount,
  };
};

const listAdminCoupons = async (query = {}) => {
  await syncOfferStatuses();
  const { page, limit, skip } = parsePagination(query);
  const where = {};

  if (query.status && query.status !== 'ALL') {
    where.status = query.status;
  } else if (!query.includeArchived) {
    where.status = { not: 'ARCHIVED' };
  }
  if (query.type) where.type = query.type;
  if (query.channel) where.channels = { has: query.channel };
  if (query.startDate || query.endDate) {
    where.startsAt = {};
    if (query.startDate) where.startsAt.gte = new Date(query.startDate);
    if (query.endDate) where.startsAt.lte = new Date(query.endDate);
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { code: { contains: q, mode: 'insensitive' } },
    ];
  }

  const orderDir = query.sortOrder === 'asc' ? 'asc' : 'desc';
  const orderBy =
    query.sortBy === 'usedCount'
      ? { usedCount: orderDir }
      : query.sortBy === 'endsAt'
        ? { endsAt: orderDir }
        : { createdAt: orderDir };

  const [items, total] = await Promise.all([
    prisma.offer.findMany({
      where,
      skip,
      take: limit,
      orderBy,
      include: { _count: { select: { redemptions: true } } },
    }),
    prisma.offer.count({ where }),
  ]);

  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCouponById = async (id) => {
  const offer = await prisma.offer.findUnique({
    where: { id },
    include: { _count: { select: { redemptions: true } } },
  });
  if (!offer) throw new AppError('Coupon not found', 404);
  return offer;
};

const createCoupon = async (payload, userId) => {
  const code = normalizeCode(payload.code) || `HOP${Date.now().toString().slice(-6)}`;
  const existing = await prisma.offer.findUnique({ where: { code } });
  if (existing) throw new AppError(`Coupon code "${code}" already exists`, 409);

  if (new Date(payload.endsAt) < new Date(payload.startsAt)) {
    throw new AppError('End date must not precede start date', 400);
  }

  const now = new Date();
  let status = payload.status || 'ACTIVE';
  if (status === 'ACTIVE' && new Date(payload.startsAt) > now) {
    status = 'SCHEDULED';
  }
  const isActive = status === 'ACTIVE';

  const created = await prisma.offer.create({
    data: {
      name: payload.name,
      code,
      description: payload.description || null,
      internalNotes: payload.internalNotes || null,
      type: payload.type,
      status,
      discountValue: payload.discountValue ?? 0,
      maxDiscountAmount: payload.maxDiscountAmount ?? null,
      minOrderAmount: payload.minOrderAmount ?? 0,
      minItemQuantity: payload.minItemQuantity ?? 0,
      buyQuantity: payload.buyQuantity ?? null,
      getQuantity: payload.getQuantity ?? null,
      rewardDiscountPercent: payload.rewardDiscountPercent ?? 100,
      targetProductIds: payload.targetProductIds || [],
      targetCategoryIds: payload.targetCategoryIds || [],
      targetBrandIds: payload.targetBrandIds || [],
      excludedProductIds: payload.excludedProductIds || [],
      excludedCategoryIds: payload.excludedCategoryIds || [],
      rewardProductIds: payload.rewardProductIds || [],
      firstOrderOnly: Boolean(payload.firstOrderOnly || payload.type === 'FIRST_ORDER'),
      customerEligibility: payload.customerEligibility || 'ALL',
      targetCustomerIds: payload.targetCustomerIds || [],
      channels: payload.channels || ['ECOM_WEB', 'ECOM_APP', 'POS'],
      isStackable: Boolean(payload.isStackable),
      oneTimeUse: Boolean(payload.oneTimeUse),
      usageLimit: payload.usageLimit ?? null,
      perCustomerLimit: payload.oneTimeUse ? 1 : (payload.perCustomerLimit ?? null),
      dailyUsageLimit: payload.dailyUsageLimit ?? null,
      priority: Number(payload.priority || 0),
      timezone: payload.timezone || 'Asia/Kolkata',
      startsAt: new Date(payload.startsAt),
      endsAt: new Date(payload.endsAt),
      isActive,
      createdById: userId || null,
      updatedById: userId || null,
    },
  });

  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'CREATE',
      module: 'Coupons',
      description: `Created coupon "${created.code}" (${created.type})`,
      targetEntity: 'Offer',
      targetId: created.id,
      newValues: { code: created.code, type: created.type, status: created.status },
    });
  }

  return created;
};

const updateCoupon = async (id, payload, userId) => {
  const existing = await getCouponById(id);
  const nextCode = payload.code !== undefined ? normalizeCode(payload.code) : existing.code;
  if (nextCode && nextCode !== existing.code) {
    const dup = await prisma.offer.findUnique({ where: { code: nextCode } });
    if (dup && dup.id !== id) throw new AppError(`Coupon code "${nextCode}" already exists`, 409);
  }

  const startsAt = payload.startsAt ? new Date(payload.startsAt) : existing.startsAt;
  const endsAt = payload.endsAt ? new Date(payload.endsAt) : existing.endsAt;
  if (endsAt < startsAt) throw new AppError('End date must not precede start date', 400);

  let status = payload.status || existing.status;
  if (payload.isActive !== undefined && !payload.status) {
    status = payload.isActive ? 'ACTIVE' : 'PAUSED';
  }
  const isActive = status === 'ACTIVE';

  const updated = await prisma.offer.update({
    where: { id },
    data: {
      ...(payload.name !== undefined ? { name: payload.name } : {}),
      ...(nextCode !== undefined ? { code: nextCode } : {}),
      ...(payload.description !== undefined ? { description: payload.description || null } : {}),
      ...(payload.internalNotes !== undefined ? { internalNotes: payload.internalNotes || null } : {}),
      ...(payload.type !== undefined ? { type: payload.type } : {}),
      status,
      isActive,
      ...(payload.discountValue !== undefined ? { discountValue: payload.discountValue } : {}),
      ...(payload.maxDiscountAmount !== undefined ? { maxDiscountAmount: payload.maxDiscountAmount } : {}),
      ...(payload.minOrderAmount !== undefined ? { minOrderAmount: payload.minOrderAmount } : {}),
      ...(payload.minItemQuantity !== undefined ? { minItemQuantity: payload.minItemQuantity } : {}),
      ...(payload.buyQuantity !== undefined ? { buyQuantity: payload.buyQuantity } : {}),
      ...(payload.getQuantity !== undefined ? { getQuantity: payload.getQuantity } : {}),
      ...(payload.rewardDiscountPercent !== undefined ? { rewardDiscountPercent: payload.rewardDiscountPercent } : {}),
      ...(payload.targetProductIds !== undefined ? { targetProductIds: payload.targetProductIds } : {}),
      ...(payload.targetCategoryIds !== undefined ? { targetCategoryIds: payload.targetCategoryIds } : {}),
      ...(payload.targetBrandIds !== undefined ? { targetBrandIds: payload.targetBrandIds } : {}),
      ...(payload.excludedProductIds !== undefined ? { excludedProductIds: payload.excludedProductIds } : {}),
      ...(payload.excludedCategoryIds !== undefined ? { excludedCategoryIds: payload.excludedCategoryIds } : {}),
      ...(payload.rewardProductIds !== undefined ? { rewardProductIds: payload.rewardProductIds } : {}),
      ...(payload.firstOrderOnly !== undefined ? { firstOrderOnly: payload.firstOrderOnly } : {}),
      ...(payload.customerEligibility !== undefined ? { customerEligibility: payload.customerEligibility } : {}),
      ...(payload.targetCustomerIds !== undefined ? { targetCustomerIds: payload.targetCustomerIds } : {}),
      ...(payload.channels !== undefined ? { channels: payload.channels } : {}),
      ...(payload.isStackable !== undefined ? { isStackable: payload.isStackable } : {}),
      ...(payload.oneTimeUse !== undefined ? { oneTimeUse: payload.oneTimeUse } : {}),
      ...(payload.usageLimit !== undefined ? { usageLimit: payload.usageLimit } : {}),
      ...(payload.perCustomerLimit !== undefined ? { perCustomerLimit: payload.perCustomerLimit } : {}),
      ...(payload.dailyUsageLimit !== undefined ? { dailyUsageLimit: payload.dailyUsageLimit } : {}),
      ...(payload.priority !== undefined ? { priority: payload.priority } : {}),
      ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
      startsAt,
      endsAt,
      updatedById: userId || null,
    },
  });

  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'UPDATE',
      module: 'Coupons',
      description: `Updated coupon "${updated.code || updated.name}" (${updated.status})`,
      targetEntity: 'Offer',
      targetId: id,
      previousValues: { status: existing.status, isActive: existing.isActive },
      newValues: { status: updated.status, isActive: updated.isActive },
    });
  }

  return updated;
};

const updateCouponStatus = async (id, payload, userId) => {
  const existing = await getCouponById(id);
  const nextStatus = payload.status || (payload.isActive ? 'ACTIVE' : 'PAUSED');
  const nextActive = nextStatus === 'ACTIVE';
  const updated = await prisma.offer.update({
    where: { id },
    data: { status: nextStatus, isActive: nextActive, updatedById: userId || null },
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Coupons',
    description: `Changed coupon "${updated.code}" status: ${existing.status} -> ${nextStatus}`,
    targetEntity: 'Offer',
    targetId: id,
  });

  return updated;
};

const duplicateCoupon = async (id, userId) => {
  const existing = await getCouponById(id);
  return createCoupon(
    {
      name: `${existing.name} (Copy)`,
      code: `${existing.code || 'HOP'}_${Date.now().toString().slice(-4)}`,
      description: existing.description,
      internalNotes: existing.internalNotes,
      type: existing.type,
      status: 'DRAFT',
      discountValue: Number(existing.discountValue),
      maxDiscountAmount: existing.maxDiscountAmount !== null ? Number(existing.maxDiscountAmount) : null,
      minOrderAmount: Number(existing.minOrderAmount),
      minItemQuantity: existing.minItemQuantity,
      buyQuantity: existing.buyQuantity,
      getQuantity: existing.getQuantity,
      rewardDiscountPercent: Number(existing.rewardDiscountPercent || 100),
      targetProductIds: existing.targetProductIds,
      targetCategoryIds: existing.targetCategoryIds,
      targetBrandIds: existing.targetBrandIds,
      excludedProductIds: existing.excludedProductIds,
      excludedCategoryIds: existing.excludedCategoryIds,
      rewardProductIds: existing.rewardProductIds,
      firstOrderOnly: existing.firstOrderOnly,
      customerEligibility: existing.customerEligibility,
      targetCustomerIds: existing.targetCustomerIds,
      channels: existing.channels,
      isStackable: existing.isStackable,
      oneTimeUse: existing.oneTimeUse,
      usageLimit: existing.usageLimit,
      perCustomerLimit: existing.perCustomerLimit,
      dailyUsageLimit: existing.dailyUsageLimit,
      priority: existing.priority,
      timezone: existing.timezone,
      startsAt: existing.startsAt.toISOString(),
      endsAt: existing.endsAt.toISOString(),
    },
    userId
  );
};

const deleteCoupon = async (id, userId) => {
  const existing = await getCouponById(id);
  const redemptionCount = await prisma.couponRedemption.count({ where: { offerId: id } });
  if (existing.usedCount > 0 || redemptionCount > 0) {
    throw new AppError('Cannot hard-delete a coupon with existing redemptions; archive it instead.', 400);
  }
  await prisma.offer.delete({ where: { id } });
  await auditLogService.record({
    actorId: userId,
    action: 'DELETE',
    module: 'Coupons',
    description: `Deleted unused coupon "${existing.code}"`,
    targetEntity: 'Offer',
    targetId: id,
  });
};

const getCouponRedemptions = async (id, query = {}) => {
  await getCouponById(id);
  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    prisma.couponRedemption.findMany({
      where: { offerId: id },
      skip,
      take: limit,
      orderBy: { redeemedAt: 'desc' },
    }),
    prisma.couponRedemption.count({ where: { offerId: id } }),
  ]);
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getCouponAnalytics = async (id) => {
  const offer = await getCouponById(id);
  const redemptions = await prisma.couponRedemption.findMany({
    where: { offerId: id, status: 'APPLIED' },
    select: { channel: true, discountAmount: true, redeemedAt: true },
    orderBy: { redeemedAt: 'asc' },
  });

  const totalDiscount = redemptions.reduce((s, r) => s + Number(r.discountAmount || 0), 0);
  const channelMap = {};
  for (const r of redemptions) {
    channelMap[r.channel] = (channelMap[r.channel] || 0) + 1;
  }

  return {
    coupon: offer,
    totalRedemptions: redemptions.length,
    remainingUsage: offer.usageLimit !== null ? Math.max(offer.usageLimit - offer.usedCount, 0) : null,
    totalDiscountGiven: Number(totalDiscount.toFixed(2)),
    averageDiscountPerOrder: redemptions.length > 0 ? Number((totalDiscount / redemptions.length).toFixed(2)) : 0,
    channelBreakdown: channelMap,
  };
};

const evaluateOffer = async ({ couponCode, items = [], subtotal = 0, customerId, channel = 'ECOM_WEB' }) => {
  if (!couponCode) {
    return { appliedOffer: null, discountTotal: 0, freeShipping: false };
  }

  const normalized = normalizeCode(couponCode);
  const now = new Date();
  const offer = await prisma.offer.findFirst({
    where: {
      code: normalized,
      isActive: true,
      status: 'ACTIVE',
      startsAt: { lte: now },
      endsAt: { gte: now },
    },
  });

  if (!offer) {
    throw new AppError(`Invalid or expired offer code: ${couponCode}`, 400);
  }

  if (offer.channels?.length > 0 && !offer.channels.includes(channel)) {
    throw new AppError(`Coupon "${normalized}" is not valid on ${channel}`, 400);
  }

  if (offer.usageLimit !== null && offer.usedCount >= offer.usageLimit) {
    throw new AppError('Offer usage limit reached', 400);
  }

  if (offer.dailyUsageLimit !== null) {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayCount = await prisma.couponRedemption.count({
      where: { offerId: offer.id, status: 'APPLIED', redeemedAt: { gte: startOfDay } },
    });
    if (todayCount >= offer.dailyUsageLimit) {
      throw new AppError('Daily redemption limit reached for this coupon', 400);
    }
  }

  if (customerId && offer.perCustomerLimit !== null) {
    const custCount = await prisma.couponRedemption.count({
      where: { offerId: offer.id, customerId, status: 'APPLIED' },
    });
    if (custCount >= offer.perCustomerLimit) {
      throw new AppError('You have reached the usage limit for this coupon', 400);
    }
  }

  if (offer.customerEligibility === 'SPECIFIC' && (!customerId || !offer.targetCustomerIds.includes(customerId))) {
    throw new AppError('This coupon is not available for your account', 400);
  }

  if (Number(subtotal) < Number(offer.minOrderAmount)) {
    throw new AppError(`Minimum order amount of ₹${offer.minOrderAmount} required for this offer`, 400);
  }

  const totalItemsQty = items.reduce((s, i) => s + Number(i.quantity || 1), 0);
  if (offer.minItemQuantity > 0 && totalItemsQty < offer.minItemQuantity) {
    throw new AppError(`Minimum ${offer.minItemQuantity} items required for this coupon`, 400);
  }

  if ((offer.firstOrderOnly || offer.type === 'FIRST_ORDER') && customerId) {
    const priorOrders = await prisma.order.count({
      where: { customerId, status: { not: 'CANCELLED' } },
    });
    if (priorOrders > 0) {
      throw new AppError('This offer is valid only on your first order', 400);
    }
  }

  // Filter eligible items based on inclusion/exclusion targeting
  const eligibleItems = items.filter((i) => {
    if (offer.excludedProductIds?.includes(i.productId)) return false;
    if (i.categoryId && offer.excludedCategoryIds?.includes(i.categoryId)) return false;
    if (offer.targetProductIds?.length > 0 && !offer.targetProductIds.includes(i.productId)) return false;
    if (offer.targetCategoryIds?.length > 0 && (!i.categoryId || !offer.targetCategoryIds.includes(i.categoryId))) return false;
    if (offer.targetBrandIds?.length > 0 && (!i.brandId || !offer.targetBrandIds.includes(i.brandId))) return false;
    return true;
  });

  const eligibleSubtotal =
    items.length > 0 &&
    (offer.targetProductIds?.length > 0 ||
      offer.targetCategoryIds?.length > 0 ||
      offer.targetBrandIds?.length > 0 ||
      offer.excludedProductIds?.length > 0 ||
      offer.excludedCategoryIds?.length > 0)
      ? eligibleItems.reduce((s, i) => s + Number(i.lineSubtotal || Number(i.unitPrice || 0) * Number(i.quantity || 1)), 0)
      : Number(subtotal);

  let discountTotal = 0;
  let freeShipping = false;

  switch (offer.type) {
    case 'PERCENTAGE':
    case 'FLASH_SALE':
    case 'FIRST_ORDER':
    case 'PRODUCT_SPECIFIC':
    case 'CATEGORY_SPECIFIC':
    case 'BUNDLE':
      discountTotal = (eligibleSubtotal * Number(offer.discountValue)) / 100;
      break;
    case 'FIXED':
    case 'COUPON':
      discountTotal = Math.min(Number(offer.discountValue), eligibleSubtotal);
      break;
    case 'FREE_SHIPPING':
      freeShipping = true;
      break;
    case 'BOGO':
    case 'BUY_X_GET_Y': {
      const buyQty = offer.buyQuantity || 1;
      const getQty = offer.getQuantity || 1;
      const pct = Number(offer.rewardDiscountPercent ?? 100) / 100;
      if (totalItemsQty >= buyQty + getQty && eligibleItems.length > 0) {
        const minUnitPrice = Math.min(...eligibleItems.map((i) => Number(i.unitPrice || 0)));
        discountTotal = minUnitPrice * getQty * pct;
      }
      break;
    }
    default:
      discountTotal = 0;
  }

  if (offer.maxDiscountAmount !== null) {
    discountTotal = Math.min(discountTotal, Number(offer.maxDiscountAmount));
  }

  discountTotal = Math.max(0, Math.min(Number(discountTotal.toFixed(2)), Number(subtotal)));

  return { appliedOffer: offer, discountTotal, freeShipping };
};

const redeemCoupon = async ({ code, orderId, cartSubtotal, cartItems = [], customerId, channel = 'ECOM_WEB' }) => {
  const result = await evaluateOffer({
    couponCode: code,
    items: cartItems,
    subtotal: cartSubtotal,
    customerId,
    channel,
  });

  if (!result.appliedOffer) {
    throw new AppError('Coupon is not valid', 400);
  }

  return prisma.$transaction(async (tx) => {
    // Atomic conditional update to prevent concurrent over-redemption
    if (result.appliedOffer.usageLimit !== null) {
      const updated = await tx.$executeRaw`
        UPDATE "Offer"
        SET "usedCount" = "usedCount" + 1, "updatedAt" = NOW()
        WHERE "id" = ${result.appliedOffer.id}
          AND "usedCount" < ${result.appliedOffer.usageLimit}
      `;
      if (updated === 0) {
        throw new AppError('Coupon usage limit reached', 400);
      }
    } else {
      await tx.offer.update({
        where: { id: result.appliedOffer.id },
        data: { usedCount: { increment: 1 } },
      });
    }

    const redemption = await tx.couponRedemption.create({
      data: {
        offerId: result.appliedOffer.id,
        customerId: customerId || null,
        orderId: orderId || null,
        channel,
        discountAmount: result.discountTotal,
        status: 'APPLIED',
      },
    });

    return {
      redemption,
      discountTotal: result.discountTotal,
      freeShipping: result.freeShipping,
      offer: result.appliedOffer,
    };
  });
};

const reverseRedemptionTx = async (tx, orderId) => {
  if (!orderId) return null;
  const redemptions = await tx.couponRedemption.findMany({
    where: { orderId, status: 'APPLIED' },
  });
  for (const r of redemptions) {
    await tx.couponRedemption.update({
      where: { id: r.id },
      data: { status: 'REVERSED', reversedAt: new Date() },
    });
    await tx.offer.update({
      where: { id: r.offerId },
      data: { usedCount: { decrement: 1 } },
    });
  }
  return redemptions.length;
};

module.exports = {
  getCouponStats,
  listAdminCoupons,
  getCouponById,
  createCoupon,
  updateCoupon,
  updateCouponStatus,
  duplicateCoupon,
  deleteCoupon,
  getCouponRedemptions,
  getCouponAnalytics,
  evaluateOffer,
  redeemCoupon,
  reverseRedemptionTx,
};
