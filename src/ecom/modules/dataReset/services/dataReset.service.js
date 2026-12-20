const { v4: uuidv4 } = require('uuid');
const { prisma } = require('../../../common/config/database');
const AppError = require('../../../common/utils/appError');
const {
  CONFIRMATION_PHRASE,
  RESET_SCOPES,
  DATA_RESET_CATEGORIES,
  CATEGORY_MAP,
} = require('../constants/dataReset.constants');
const repo = require('../repositories/dataReset.repository');

const getOverview = async () => {
  const now = new Date();
  const [
    productsTotal,
    productsActive,
    productsArchived,
    productsLatest,
    variantsTotal,
    variantsActive,
    variantsArchived,
    categoriesTotal,
    categoriesActive,
    categoriesArchived,
    brandsTotal,
    brandsActive,
    brandsArchived,
    inventoryTotal,
    stockMovementsTotal,
    ordersTotal,
    ordersProtected,
    ordersResettable,
    ordersLatest,
    orderItemsTotal,
    orderItemsProtected,
    customersTotal,
    customersActive,
    addressesTotal,
    couponsTotal,
    couponsActive,
    bannersTotal,
    bannersActive,
    campaignsTotal,
    campaignsActive,
    reviewsTotal,
    wishlistsTotal,
    cartsTotal,
    cartItemsTotal,
    notificationsTotal,
    notificationsUnread,
    expiredSessions,
    expiredResetTokens,
    guestCarts,
    paymentsTotal,
    invoicesTotal,
    returnsTotal,
    auditLogsTotal,
  ] = await Promise.all([
    prisma.product.count(),
    prisma.product.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
    prisma.product.count({ where: { OR: [{ deletedAt: { not: null } }, { status: 'ARCHIVED' }] } }),
    prisma.product.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.productVariant.count(),
    prisma.productVariant.count({ where: { deletedAt: null, isActive: true } }),
    prisma.productVariant.count({ where: { OR: [{ deletedAt: { not: null } }, { isActive: false }] } }),
    prisma.category.count(),
    prisma.category.count({ where: { deletedAt: null, isActive: true } }),
    prisma.category.count({ where: { OR: [{ deletedAt: { not: null } }, { isActive: false }] } }),
    prisma.brand.count(),
    prisma.brand.count({ where: { deletedAt: null, isActive: true } }),
    prisma.brand.count({ where: { OR: [{ deletedAt: { not: null } }, { isActive: false }] } }),
    prisma.inventory.count(),
    prisma.stockMovement.count(),
    prisma.order.count(),
    prisma.order.count({ where: repo.protectedOrderWhere }),
    prisma.order.count({ where: repo.resettableOrderWhere }),
    prisma.order.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } }),
    prisma.orderItem.count(),
    prisma.orderItem.count({ where: { order: repo.protectedOrderWhere } }),
    prisma.customer.count(),
    prisma.customer.count({ where: { user: { isActive: true, deletedAt: null } } }),
    prisma.customerAddress.count(),
    prisma.offer.count(),
    prisma.offer.count({ where: { isActive: true } }),
    prisma.banner.count(),
    prisma.banner.count({ where: { isActive: true } }),
    prisma.campaign.count(),
    prisma.campaign.count({ where: { isActive: true } }),
    prisma.review.count(),
    prisma.wishlistItem.count(),
    prisma.cart.count(),
    prisma.cartItem.count(),
    prisma.notification.count(),
    prisma.notification.count({ where: { isRead: false } }),
    prisma.userSession.count({ where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { not: null } }] } }),
    prisma.passwordResetToken.count({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] } }),
    prisma.cart.count({ where: { customerId: null } }),
    prisma.payment.count(),
    prisma.invoice.count(),
    prisma.returnRequest.count(),
    prisma.auditLog.count(),
  ]);

  const countsMap = {
    products: {
      totalRecords: productsTotal,
      activeRecords: productsActive,
      archivedRecords: productsArchived,
      relatedRecordCount: variantsTotal + reviewsTotal + wishlistsTotal,
      lastUpdatedAt: productsLatest?.updatedAt || null,
    },
    product_variants: {
      totalRecords: variantsTotal,
      activeRecords: variantsActive,
      archivedRecords: variantsArchived,
      relatedRecordCount: inventoryTotal + cartItemsTotal + orderItemsTotal,
      lastUpdatedAt: productsLatest?.updatedAt || null,
    },
    categories: {
      totalRecords: categoriesTotal,
      activeRecords: categoriesActive,
      archivedRecords: categoriesArchived,
      relatedRecordCount: productsTotal,
      lastUpdatedAt: null,
    },
    brands: {
      totalRecords: brandsTotal,
      activeRecords: brandsActive,
      archivedRecords: brandsArchived,
      relatedRecordCount: productsTotal,
      lastUpdatedAt: null,
    },
    inventory_records: {
      totalRecords: inventoryTotal,
      activeRecords: inventoryTotal,
      archivedRecords: 0,
      relatedRecordCount: stockMovementsTotal,
      lastUpdatedAt: null,
    },
    orders: {
      totalRecords: ordersTotal,
      activeRecords: ordersResettable,
      archivedRecords: ordersProtected,
      relatedRecordCount: orderItemsTotal + paymentsTotal + invoicesTotal,
      lastUpdatedAt: ordersLatest?.updatedAt || null,
    },
    order_items: {
      totalRecords: orderItemsTotal,
      activeRecords: orderItemsTotal - orderItemsProtected,
      archivedRecords: orderItemsProtected,
      relatedRecordCount: ordersTotal,
      lastUpdatedAt: ordersLatest?.updatedAt || null,
    },
    customers: {
      totalRecords: customersTotal,
      activeRecords: customersActive,
      archivedRecords: Math.max(0, customersTotal - customersActive),
      relatedRecordCount: addressesTotal + ordersTotal,
      lastUpdatedAt: null,
    },
    customer_addresses: {
      totalRecords: addressesTotal,
      activeRecords: addressesTotal,
      archivedRecords: 0,
      relatedRecordCount: customersTotal,
      lastUpdatedAt: null,
    },
    coupons: {
      totalRecords: couponsTotal,
      activeRecords: couponsActive,
      archivedRecords: Math.max(0, couponsTotal - couponsActive),
      relatedRecordCount: 0,
      lastUpdatedAt: null,
    },
    banners: {
      totalRecords: bannersTotal,
      activeRecords: bannersActive,
      archivedRecords: Math.max(0, bannersTotal - bannersActive),
      relatedRecordCount: campaignsTotal,
      lastUpdatedAt: null,
    },
    marketing_content: {
      totalRecords: campaignsTotal,
      activeRecords: campaignsActive,
      archivedRecords: Math.max(0, campaignsTotal - campaignsActive),
      relatedRecordCount: bannersTotal,
      lastUpdatedAt: null,
    },
    reviews: {
      totalRecords: reviewsTotal,
      activeRecords: reviewsTotal,
      archivedRecords: 0,
      relatedRecordCount: productsTotal,
      lastUpdatedAt: null,
    },
    wishlists: {
      totalRecords: wishlistsTotal,
      activeRecords: wishlistsTotal,
      archivedRecords: 0,
      relatedRecordCount: productsTotal,
      lastUpdatedAt: null,
    },
    cart_data: {
      totalRecords: cartsTotal,
      activeRecords: cartsTotal,
      archivedRecords: 0,
      relatedRecordCount: cartItemsTotal,
      lastUpdatedAt: null,
    },
    notifications: {
      totalRecords: notificationsTotal,
      activeRecords: notificationsUnread,
      archivedRecords: Math.max(0, notificationsTotal - notificationsUnread),
      relatedRecordCount: 0,
      lastUpdatedAt: null,
    },
    temporary_data: {
      totalRecords: expiredSessions + expiredResetTokens + guestCarts,
      activeRecords: guestCarts,
      archivedRecords: expiredSessions + expiredResetTokens,
      relatedRecordCount: 0,
      lastUpdatedAt: null,
    },
  };

  return {
    categories: DATA_RESET_CATEGORIES.map((meta) => ({
      ...meta,
      ...(countsMap[meta.key] || {
        totalRecords: 0,
        activeRecords: 0,
        archivedRecords: 0,
        relatedRecordCount: 0,
        lastUpdatedAt: null,
      }),
    })),
    protectedSummary: {
      payments: paymentsTotal,
      invoices: invoicesTotal,
      returns: returnsTotal,
      protectedOrders: ordersProtected,
      auditLogs: auditLogsTotal,
    },
  };
};

const previewReset = async ({ scope = RESET_SCOPES.SELECTED_MODULES, categories = [], selectedIds = {} }) => {
  const uniqueCategories = Array.from(new Set(categories));
  const selectedForDeletion = {};
  const dependentRecords = {};
  const retainedRecords = {};
  const blockingRecords = {};

  const now = new Date();
  const [paymentsCount, invoicesCount, returnsCount, protectedOrdersCount, auditCount] = await Promise.all([
    prisma.payment.count(),
    prisma.invoice.count(),
    prisma.returnRequest.count(),
    prisma.order.count({ where: repo.protectedOrderWhere }),
    prisma.auditLog.count(),
  ]);

  retainedRecords.paymentTransactions = paymentsCount;
  retainedRecords.financialInvoices = invoicesCount;
  retainedRecords.refundAndReturnRecords = returnsCount;
  retainedRecords.completedOrPaidOrders = protectedOrdersCount;
  retainedRecords.auditHistoryLogs = auditCount;

  let requiresBackupVerification = false;

  for (const cat of uniqueCategories) {
    if (CATEGORY_MAP[cat]?.highImpact) requiresBackupVerification = true;
    const ids = Array.isArray(selectedIds[cat]) && selectedIds[cat].length ? selectedIds[cat] : null;

    switch (cat) {
      case 'products': {
        const where = ids ? { id: { in: ids } } : {};
        const [prodCount, referencedProdCount, variantCount, reviewCount, wishlistCount, cartItemCount, invCount] =
          await Promise.all([
            prisma.product.count({ where }),
            prisma.product.count({
              where: { ...where, variants: { some: { orderItems: { some: { order: repo.protectedOrderWhere } } } } },
            }),
            prisma.productVariant.count({ where: ids ? { productId: { in: ids } } : {} }),
            prisma.review.count({ where: ids ? { productId: { in: ids } } : {} }),
            prisma.wishlistItem.count({ where: ids ? { productId: { in: ids } } : {} }),
            prisma.cartItem.count({ where: ids ? { variant: { productId: { in: ids } } } : {} }),
            prisma.inventory.count({ where: ids ? { variant: { productId: { in: ids } } } : {} }),
          ]);
        selectedForDeletion.products = Math.max(0, prodCount - referencedProdCount);
        if (referencedProdCount > 0) {
          retainedRecords.archivedProductsWithOrderHistory = referencedProdCount;
          blockingRecords.productsLinkedToCompletedOrders = referencedProdCount;
        }
        dependentRecords.productVariants = variantCount;
        dependentRecords.reviews = reviewCount;
        dependentRecords.wishlistItems = wishlistCount;
        dependentRecords.cartItems = cartItemCount;
        dependentRecords.inventoryRecords = invCount;
        break;
      }
      case 'product_variants': {
        const where = ids ? { id: { in: ids } } : {};
        const [totalVar, referencedVar, invCount, cartItemCount, barcodeCount] = await Promise.all([
          prisma.productVariant.count({ where }),
          prisma.productVariant.count({
            where: { ...where, orderItems: { some: { order: repo.protectedOrderWhere } } },
          }),
          prisma.inventory.count({ where: ids ? { variantId: { in: ids } } : {} }),
          prisma.cartItem.count({ where: ids ? { variantId: { in: ids } } : {} }),
          prisma.barcode.count({ where: ids ? { variantId: { in: ids } } : {} }),
        ]);
        selectedForDeletion.product_variants = Math.max(0, totalVar - referencedVar);
        if (referencedVar > 0) {
          retainedRecords.archivedVariantsWithOrderHistory = referencedVar;
          blockingRecords.variantsLinkedToCompletedOrders = referencedVar;
        }
        dependentRecords.inventoryRecords = invCount;
        dependentRecords.cartItems = cartItemCount;
        dependentRecords.barcodes = barcodeCount;
        break;
      }
      case 'categories': {
        const where = ids ? { id: { in: ids } } : {};
        const [catCount, linkedProds] = await Promise.all([
          prisma.category.count({ where }),
          prisma.product.count({ where: ids ? { categoryId: { in: ids } } : { categoryId: { not: null } } }),
        ]);
        selectedForDeletion.categories = catCount;
        dependentRecords.productsUnlinkedFromCategory = linkedProds;
        break;
      }
      case 'brands': {
        const where = ids ? { id: { in: ids } } : {};
        const [brandCount, linkedProds] = await Promise.all([
          prisma.brand.count({ where }),
          prisma.product.count({ where: ids ? { brandId: { in: ids } } : { brandId: { not: null } } }),
        ]);
        selectedForDeletion.brands = brandCount;
        dependentRecords.productsUnlinkedFromBrand = linkedProds;
        break;
      }
      case 'inventory_records': {
        const [invCount, movementCount] = await Promise.all([
          prisma.inventory.count(),
          prisma.stockMovement.count(),
        ]);
        selectedForDeletion.inventory_records = invCount;
        dependentRecords.stockMovements = movementCount;
        break;
      }
      case 'orders': {
        const where = ids
          ? { id: { in: ids }, ...repo.resettableOrderWhere }
          : repo.resettableOrderWhere;
        const [resettableOrders, resettableItems] = await Promise.all([
          prisma.order.count({ where }),
          prisma.orderItem.count({ where: { order: where } }),
        ]);
        selectedForDeletion.orders = resettableOrders;
        dependentRecords.resettableOrderItems = resettableItems;
        if (protectedOrdersCount > 0) {
          blockingRecords.protectedPaidOrDeliveredOrders = protectedOrdersCount;
        }
        break;
      }
      case 'order_items': {
        const where = ids
          ? { id: { in: ids }, order: repo.resettableOrderWhere }
          : { order: repo.resettableOrderWhere };
        const count = await prisma.orderItem.count({ where });
        selectedForDeletion.order_items = count;
        break;
      }
      case 'customers': {
        const where = ids ? { id: { in: ids } } : {};
        const [custCount, addrCount, cartCount] = await Promise.all([
          prisma.customer.count({ where }),
          prisma.customerAddress.count({ where: ids ? { customerId: { in: ids } } : {} }),
          prisma.cart.count({ where: ids ? { customerId: { in: ids } } : { customerId: { not: null } } }),
        ]);
        selectedForDeletion.customers = custCount;
        dependentRecords.customerAddresses = addrCount;
        dependentRecords.customerCarts = cartCount;
        break;
      }
      case 'customer_addresses': {
        selectedForDeletion.customer_addresses = await prisma.customerAddress.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'coupons': {
        selectedForDeletion.coupons = await prisma.offer.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'banners': {
        selectedForDeletion.banners = await prisma.banner.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'marketing_content': {
        const [campaignCount, bannerCount] = await Promise.all([
          prisma.campaign.count({ where: ids ? { id: { in: ids } } : {} }),
          prisma.banner.count({ where: ids ? { campaignId: { in: ids } } : { campaignId: { not: null } } }),
        ]);
        selectedForDeletion.marketing_content = campaignCount;
        dependentRecords.unlinkedCampaignBanners = bannerCount;
        break;
      }
      case 'reviews': {
        selectedForDeletion.reviews = await prisma.review.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'wishlists': {
        selectedForDeletion.wishlists = await prisma.wishlistItem.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'cart_data': {
        const [cartCount, cartItemCount] = await Promise.all([
          prisma.cart.count({ where: ids ? { id: { in: ids } } : {} }),
          prisma.cartItem.count({ where: ids ? { cartId: { in: ids } } : {} }),
        ]);
        selectedForDeletion.cart_data = cartCount;
        dependentRecords.cartItems = cartItemCount;
        break;
      }
      case 'notifications': {
        selectedForDeletion.notifications = await prisma.notification.count({
          where: ids ? { id: { in: ids } } : {},
        });
        break;
      }
      case 'temporary_data': {
        const [expiredSess, expiredTok, guestCarts] = await Promise.all([
          prisma.userSession.count({ where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { not: null } }] } }),
          prisma.passwordResetToken.count({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] } }),
          prisma.cart.count({ where: { customerId: null } }),
        ]);
        selectedForDeletion.temporary_data = expiredSess + expiredTok + guestCarts;
        break;
      }
      default:
        break;
    }
  }

  const totalSelected = Object.values(selectedForDeletion).reduce((sum, n) => sum + Number(n || 0), 0);
  const totalDependent = Object.values(dependentRecords).reduce((sum, n) => sum + Number(n || 0), 0);

  await repo.recordAudit({
    action: 'DATA_RESET_PREVIEWED',
    metadata: {
      scope,
      categories: uniqueCategories,
      totalSelectedForDeletion: totalSelected,
      totalDependentRecords: totalDependent,
    },
  });

  return {
    scope,
    categories: uniqueCategories,
    requiresBackupVerification: requiresBackupVerification && scope !== RESET_SCOPES.TEMPORARY_DATA,
    confirmationPhraseRequired: CONFIRMATION_PHRASE,
    summary: {
      totalSelectedForDeletion: totalSelected,
      totalDependentRecords: totalDependent,
    },
    selectedForDeletion,
    dependentRecords,
    retainedRecords,
    blockingRecords,
  };
};

const executeReset = async (payload, actor) => {
  const {
    scope = RESET_SCOPES.SELECTED_MODULES,
    categories = [],
    selectedIds = {},
    confirmationPhrase,
    backupVerified,
    backupReference,
    idempotencyKey,
  } = payload;

  if (confirmationPhrase !== CONFIRMATION_PHRASE) {
    throw new AppError(`Invalid confirmation phrase. Enter "${CONFIRMATION_PHRASE}" exactly.`, 400);
  }

  if (idempotencyKey) {
    const existingOp = await repo.findByIdempotencyKey(idempotencyKey);
    if (existingOp) {
      return existingOp;
    }
  }

  const running = await repo.findRunningOperation();
  if (running) {
    throw new AppError('Another data reset operation is already in progress. Please wait.', 409);
  }

  const preview = await previewReset({ scope, categories, selectedIds });
  if (preview.requiresBackupVerification && (!backupVerified || !backupReference || !backupReference.trim())) {
    throw new AppError('Backup verification and a backup reference ID are required for high-impact resets.', 400);
  }

  const auditReference = `RST-${Date.now()}-${uuidv4().slice(0, 6).toUpperCase()}`;
  const operation = await repo.createOperation({
    idempotencyKey: idempotencyKey || null,
    requestedById: actor.id,
    approvedById: actor.id,
    scope,
    categories: preview.categories,
    selectedIds,
    backupVerified: Boolean(backupVerified),
    backupReference: backupReference || null,
    previewSnapshot: preview,
    status: 'RUNNING',
    auditReference,
    startedAt: new Date(),
  });

  const affectedCounts = {};
  const now = new Date();

  try {
    await prisma.$transaction(
      async (tx) => {
        for (const cat of preview.categories) {
          const ids = Array.isArray(selectedIds[cat]) && selectedIds[cat].length ? selectedIds[cat] : null;

          switch (cat) {
            case 'cart_data': {
              const res = await tx.cart.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.cart_data = res.count;
              break;
            }
            case 'wishlists': {
              const res = await tx.wishlistItem.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.wishlists = res.count;
              break;
            }
            case 'reviews': {
              const res = await tx.review.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.reviews = res.count;
              break;
            }
            case 'notifications': {
              const res = await tx.notification.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.notifications = res.count;
              break;
            }
            case 'temporary_data': {
              const [s, t, g] = await Promise.all([
                tx.userSession.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { revokedAt: { not: null } }] } }),
                tx.passwordResetToken.deleteMany({ where: { OR: [{ expiresAt: { lt: now } }, { usedAt: { not: null } }] } }),
                tx.cart.deleteMany({ where: { customerId: null } }),
              ]);
              affectedCounts.temporary_data = s.count + t.count + g.count;
              break;
            }
            case 'coupons': {
              const res = await tx.offer.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.coupons = res.count;
              break;
            }
            case 'banners': {
              const res = await tx.banner.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.banners = res.count;
              break;
            }
            case 'marketing_content': {
              const res = await tx.campaign.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.marketing_content = res.count;
              break;
            }
            case 'customer_addresses': {
              const res = await tx.customerAddress.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.customer_addresses = res.count;
              break;
            }
            case 'inventory_records': {
              const [movRes, invRes] = await Promise.all([
                tx.stockMovement.deleteMany({}),
                tx.inventory.deleteMany({}),
              ]);
              affectedCounts.inventory_records = invRes.count;
              affectedCounts.stock_movements = movRes.count;
              break;
            }
            case 'order_items': {
              const res = await tx.orderItem.deleteMany({
                where: ids ? { id: { in: ids }, order: repo.resettableOrderWhere } : { order: repo.resettableOrderWhere },
              });
              affectedCounts.order_items = res.count;
              break;
            }
            case 'orders': {
              const res = await tx.order.deleteMany({
                where: ids ? { id: { in: ids }, ...repo.resettableOrderWhere } : repo.resettableOrderWhere,
              });
              affectedCounts.orders = res.count;
              break;
            }
            case 'product_variants': {
              const where = ids ? { id: { in: ids } } : {};
              const protectedIds = (
                await tx.productVariant.findMany({
                  where: { ...where, orderItems: { some: {} } },
                  select: { id: true },
                })
              ).map((v) => v.id);

              if (protectedIds.length) {
                await tx.productVariant.updateMany({
                  where: { id: { in: protectedIds } },
                  data: { isActive: false, deletedAt: now },
                });
                affectedCounts.product_variants_archived = protectedIds.length;
              }
              const delRes = await tx.productVariant.deleteMany({
                where: { ...where, id: { notIn: protectedIds } },
              });
              affectedCounts.product_variants = delRes.count;
              break;
            }
            case 'products': {
              const where = ids ? { id: { in: ids } } : {};
              const protectedProdIds = (
                await tx.product.findMany({
                  where: { ...where, variants: { some: { orderItems: { some: {} } } } },
                  select: { id: true },
                })
              ).map((p) => p.id);

              if (protectedProdIds.length) {
                await tx.product.updateMany({
                  where: { id: { in: protectedProdIds } },
                  data: { status: 'ARCHIVED', deletedAt: now },
                });
                affectedCounts.products_archived = protectedProdIds.length;
              }
              const delRes = await tx.product.deleteMany({
                where: { ...where, id: { notIn: protectedProdIds } },
              });
              affectedCounts.products = delRes.count;
              break;
            }
            case 'categories': {
              const res = await tx.category.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.categories = res.count;
              break;
            }
            case 'brands': {
              const res = await tx.brand.deleteMany({ where: ids ? { id: { in: ids } } : {} });
              affectedCounts.brands = res.count;
              break;
            }
            case 'customers': {
              const where = ids ? { id: { in: ids } } : {};
              const customersWithOrders = (
                await tx.customer.findMany({
                  where: { ...where, orders: { some: {} } },
                  select: { id: true, userId: true },
                })
              );
              const protectedCustIds = customersWithOrders.map((c) => c.id);
              if (protectedCustIds.length) {
                await tx.user.updateMany({
                  where: { id: { in: customersWithOrders.map((c) => c.userId) } },
                  data: { isActive: false, deletedAt: now },
                });
                affectedCounts.customers_deactivated = protectedCustIds.length;
              }
              const deletable = await tx.customer.findMany({
                where: { ...where, id: { notIn: protectedCustIds } },
                select: { id: true, userId: true },
              });
              if (deletable.length) {
                await tx.customer.deleteMany({ where: { id: { in: deletable.map((c) => c.id) } } });
                await tx.user.deleteMany({ where: { id: { in: deletable.map((c) => c.userId) } } });
              }
              affectedCounts.customers = deletable.length;
              break;
            }
            default:
              break;
          }
        }
      },
      { timeout: 30000 }
    );

    const completed = await repo.updateOperation(operation.id, {
      status: 'COMPLETED',
      affectedCounts,
      retainedCounts: preview.retainedRecords,
      completedAt: new Date(),
    });

    await repo.recordAudit({
      actorId: actor.id,
      action: 'DATA_RESET_EXECUTED',
      metadata: {
        operationId: operation.id,
        auditReference,
        scope,
        categories: preview.categories,
        affectedCounts,
        backupReference: backupReference || null,
      },
    });

    return completed;
  } catch (err) {
    const failureReason = err instanceof Error ? err.message : 'Data reset transaction failed';
    await repo.updateOperation(operation.id, {
      status: 'FAILED',
      failureReason,
      completedAt: new Date(),
    });

    await repo.recordAudit({
      actorId: actor.id,
      action: 'DATA_RESET_FAILED',
      metadata: {
        operationId: operation.id,
        auditReference,
        error: failureReason,
      },
    });

    throw new AppError(`Data reset failed: ${failureReason}`, 500);
  }
};

const listHistory = ({ page = 1, limit = 20 }) => {
  const p = Math.max(1, Number(page) || 1);
  const l = Math.min(100, Math.max(1, Number(limit) || 20));
  return repo.listOperations({ skip: (p - 1) * l, limit: l });
};

const getOperationDetails = async (id) => {
  const op = await repo.getOperationById(id);
  if (!op) throw new AppError('Reset operation not found', 404);
  return op;
};

module.exports = {
  getOverview,
  previewReset,
  executeReset,
  listHistory,
  getOperationDetails,
};
