const express = require('express');
const { authenticate } = require('../../../common/middleware/auth.middleware');
const { requireRoles, requirePermissions } = require('../../../common/middleware/permission.middleware');
const { ROLES } = require('../../../common/constants/roles');
const controller = require('../controllers/admin.ecommerce.controller');

const router = express.Router();
router.use(authenticate, requireRoles(ROLES.ADMIN, ROLES.STORE_MANAGER));

router.get('/dashboard', controller.dashboard);

router.get('/products', controller.listProducts);
router.post('/products', controller.createProduct);
router.get('/products/:id', controller.getProduct);
router.patch('/products/:id', controller.updateProduct);
router.delete('/products/:id', controller.deleteProduct);

router.get('/categories', controller.listCategories);
router.post('/categories', controller.createCategory);
router.patch('/categories/:id', controller.updateCategory);
router.delete('/categories/:id', controller.deleteCategory);

router.get('/orders/stats', requirePermissions('orders.view'), controller.orderStats);
router.get('/orders/export', requirePermissions('orders.export'), controller.exportOrders);
router.get('/orders', requirePermissions('orders.view'), controller.listOrders);
router.get('/orders/:id', requirePermissions('orders.view'), controller.getOrder);
router.get('/orders/:id/invoice', requirePermissions('orders.view'), controller.getOrderInvoice);
router.patch('/orders/:id/status', requirePermissions('orders.update'), controller.updateOrderStatus);

router.get('/inventory', controller.listInventory);
router.post('/inventory/adjustments', controller.adjustInventory);
router.get('/inventory/movements', controller.listMovements);

router.get('/customers', controller.listCustomers);
router.get('/customers/:id', controller.getCustomer);

router.get('/coupons', controller.listCoupons);
router.post('/coupons', controller.createCoupon);
router.patch('/coupons/:id', controller.updateCoupon);

router.get('/banners', controller.listBanners);
router.post('/banners', controller.createBanner);
router.patch('/banners/:id', controller.updateBanner);

router.get('/reviews', controller.listReviews);
router.patch('/reviews/:id', controller.moderateReview);

router.get('/returns', controller.listReturns);
router.patch('/returns/:id', controller.updateReturn);

module.exports = router;
