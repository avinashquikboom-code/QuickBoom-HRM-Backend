require('dotenv').config();
const bcrypt = require('bcryptjs');
const { prisma } = require('../src/common/config/database');

const ROLES = [
  { code: 'SUPER_ADMIN', name: 'Super Admin', description: 'Full platform access', isSystem: true },
  { code: 'ADMIN', name: 'Admin', description: 'Central admin panel access', isSystem: true },
  { code: 'STORE_MANAGER', name: 'Store Manager', description: 'Store and inventory operations', isSystem: true },
  { code: 'PRODUCT_MANAGER', name: 'Product Manager', description: 'Manage products, categories, and brands', isSystem: false },
  { code: 'INVENTORY_MANAGER', name: 'Inventory Manager', description: 'Manage warehouse stock and adjustments', isSystem: false },
  { code: 'ORDER_MANAGER', name: 'Order Manager', description: 'Manage orders, fulfillment, and customers', isSystem: false },
  { code: 'CUSTOMER_SUPPORT', name: 'Customer Support', description: 'Handle customer inquiries, orders, and returns', isSystem: false },
  { code: 'MARKETING_MANAGER', name: 'Marketing Manager', description: 'Manage banners, campaigns, and coupons', isSystem: false },
  { code: 'REPORT_VIEWER', name: 'Report Viewer', description: 'Read-only analytics and reports access', isSystem: false },
  { code: 'POS_OPERATOR', name: 'POS Operator', description: 'POS billing and register operations', isSystem: true },
  { code: 'DELIVERY_AGENT', name: 'Delivery Agent', description: 'Assigned delivery fulfillment', isSystem: true },
  { code: 'CUSTOMER', name: 'Customer', description: 'Ecommerce customer account', isSystem: true },
];

const PERMISSIONS = [
  { code: 'dashboard.view', module: 'Dashboard', description: 'View admin dashboard' },
  { code: 'dashboard.analytics.view', module: 'Dashboard', description: 'View analytics charts' },
  { code: 'products.view', module: 'Products', description: 'View products' },
  { code: 'products.create', module: 'Products', description: 'Create products' },
  { code: 'products.update', module: 'Products', description: 'Update products' },
  { code: 'products.delete', module: 'Products', description: 'Archive/delete products' },
  { code: 'categories.view', module: 'Categories', description: 'View categories & brands' },
  { code: 'categories.create', module: 'Categories', description: 'Create categories & brands' },
  { code: 'categories.update', module: 'Categories', description: 'Update categories & brands' },
  { code: 'categories.delete', module: 'Categories', description: 'Archive/delete categories' },
  { code: 'inventory.view', module: 'Inventory', description: 'View stock levels' },
  { code: 'inventory.adjust', module: 'Inventory', description: 'Adjust stock quantities' },
  { code: 'inventory.manage', module: 'Inventory', description: 'Manage warehouses & transfers' },
  { code: 'orders.view', module: 'Orders', description: 'View customer orders' },
  { code: 'orders.update', module: 'Orders', description: 'Update order status & notes' },
  { code: 'orders.cancel', module: 'Orders', description: 'Cancel orders' },
  { code: 'orders.export', module: 'Orders', description: 'Export order data' },
  { code: 'customers.view', module: 'Customers', description: 'View customers' },
  { code: 'customers.update', module: 'Customers', description: 'Update customer records' },
  { code: 'customers.export', module: 'Customers', description: 'Export customer data' },
  { code: 'marketing.view', module: 'Marketing', description: 'View banners & campaigns' },
  { code: 'marketing.manage', module: 'Marketing', description: 'Create & manage banners/campaigns' },
  { code: 'coupons.view', module: 'Coupons', description: 'View coupons & offers' },
  { code: 'coupons.create', module: 'Coupons', description: 'Create coupons & offers' },
  { code: 'coupons.update', module: 'Coupons', description: 'Update coupons & offers' },
  { code: 'coupons.delete', module: 'Coupons', description: 'Delete coupons & offers' },
  { code: 'reports.view', module: 'Reports', description: 'View sales & customer reports' },
  { code: 'reports.export', module: 'Reports', description: 'Export reports' },
  { code: 'users.view', module: 'Users & Roles', description: 'View admin users' },
  { code: 'users.create', module: 'Users & Roles', description: 'Create admin users' },
  { code: 'users.update', module: 'Users & Roles', description: 'Edit admin users' },
  { code: 'users.deactivate', module: 'Users & Roles', description: 'Activate/deactivate admin users' },
  { code: 'roles.view', module: 'Users & Roles', description: 'View roles' },
  { code: 'roles.create', module: 'Users & Roles', description: 'Create custom roles' },
  { code: 'roles.update', module: 'Users & Roles', description: 'Update custom roles' },
  { code: 'roles.delete', module: 'Users & Roles', description: 'Delete custom roles' },
  { code: 'permissions.manage', module: 'Users & Roles', description: 'Manage role permissions' },
  { code: 'integrations.view', module: 'Settings', description: 'View external integrations' },
  { code: 'integrations.manage', module: 'Settings', description: 'Configure & test external integrations' },
  { code: 'data_reset.view', module: 'Settings', description: 'View data reset categories & history' },
  { code: 'data_reset.execute', module: 'Settings', description: 'Execute safe data reset operations' },
  { code: 'audit_logs.view', module: 'Settings', description: 'View system & admin audit logs' },
  { code: 'audit_logs.export', module: 'Settings', description: 'Export audit logs CSV' },
  { code: 'store_settings.view', module: 'Settings', description: 'View store general, payment, GST, and shipping settings' },
  { code: 'store_settings.manage', module: 'Settings', description: 'Update store general, payment, GST, and shipping settings' },
  { code: 'returns.view', module: 'Returns', description: 'View return requests' },
  { code: 'returns.manage', module: 'Returns', description: 'Approve, reject, and process returns' },
  { code: 'refunds.view', module: 'Returns', description: 'View refund records' },
  { code: 'refunds.manage', module: 'Returns', description: 'Initiate and process refunds' },
  { code: 'reviews.view', module: 'Reviews', description: 'View product reviews' },
  { code: 'reviews.moderate', module: 'Reviews', description: 'Approve, reject, and flag product reviews' },
];

const ROLE_PERMISSION_PRESETS = {
  ADMIN: PERMISSIONS.map((p) => p.code).filter((c) => c !== 'permissions.manage' && c !== 'data_reset.execute'),
  STORE_MANAGER: ['dashboard.view', 'products.view', 'categories.view', 'inventory.view', 'inventory.adjust', 'orders.view', 'orders.update', 'customers.view'],
  PRODUCT_MANAGER: ['dashboard.view', 'products.view', 'products.create', 'products.update', 'products.delete', 'categories.view', 'categories.create', 'categories.update'],
  INVENTORY_MANAGER: ['dashboard.view', 'products.view', 'inventory.view', 'inventory.adjust', 'inventory.manage'],
  ORDER_MANAGER: ['dashboard.view', 'orders.view', 'orders.update', 'orders.cancel', 'orders.export', 'customers.view'],
  CUSTOMER_SUPPORT: ['dashboard.view', 'orders.view', 'customers.view', 'customers.update'],
  MARKETING_MANAGER: ['dashboard.view', 'marketing.view', 'marketing.manage', 'coupons.view', 'coupons.create', 'coupons.update'],
  REPORT_VIEWER: ['dashboard.view', 'dashboard.analytics.view', 'reports.view', 'reports.export'],
};

async function seed() {
  const roleMap = {};
  for (const r of ROLES) {
    const role = await prisma.role.upsert({
      where: { code: r.code },
      update: { name: r.name, description: r.description, isSystem: r.isSystem },
      create: r,
    });
    roleMap[r.code] = role;
  }

  const permMap = {};
  for (const p of PERMISSIONS) {
    const perm = await prisma.permission.upsert({
      where: { code: p.code },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permMap[p.code] = perm;
  }

  for (const [roleCode, permCodes] of Object.entries(ROLE_PERMISSION_PRESETS)) {
    const role = roleMap[roleCode];
    if (!role) continue;
    for (const code of permCodes) {
      const perm = permMap[code];
      if (!perm) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId: perm.id } },
        update: {},
        create: { roleId: role.id, permissionId: perm.id },
      });
    }
  }

  const superAdminRole = roleMap.SUPER_ADMIN;
  const passwordHash = await bcrypt.hash(process.env.SEED_ADMIN_PASSWORD || 'Hopkid@2026', 10);

  await prisma.user.upsert({
    where: { email: 'admin@hopkid.in' },
    update: {},
    create: {
      email: 'admin@hopkid.in',
      phone: '9999999999',
      fullName: 'Hopkid Super Admin',
      passwordHash,
      roleId: superAdminRole.id,
    },
  });

  await prisma.warehouse.upsert({
    where: { code: 'HOPKID-MAIN' },
    update: {},
    create: {
      code: 'HOPKID-MAIN',
      name: 'Hopkid Main Warehouse',
      type: 'WAREHOUSE',
      city: 'Ahmedabad',
      state: 'Gujarat',
    },
  });

  console.log('Seed completed successfully');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
