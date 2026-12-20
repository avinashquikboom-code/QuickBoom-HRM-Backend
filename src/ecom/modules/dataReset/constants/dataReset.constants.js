const CONFIRMATION_PHRASE = 'RESET HOPKID DATA';

const RESET_SCOPES = {
  SELECTED_MODULES: 'SELECTED_MODULES',
  TEMPORARY_DATA: 'TEMPORARY_DATA',
  SELECTED_RECORDS: 'SELECTED_RECORDS',
};

const DATA_RESET_CATEGORIES = [
  {
    key: 'products',
    label: 'Products',
    group: 'Catalog',
    eligibility: 'PROTECTED_PARTIAL',
    highImpact: true,
    description: 'Product catalog entries. Products linked to historical orders are archived to preserve order snapshots.',
  },
  {
    key: 'product_variants',
    label: 'Product Variants',
    group: 'Catalog',
    eligibility: 'PROTECTED_PARTIAL',
    highImpact: true,
    description: 'SKU variants, sizes, and colors. Variants referenced by paid/completed orders are archived instead of deleted.',
  },
  {
    key: 'categories',
    label: 'Categories',
    group: 'Catalog',
    eligibility: 'ELIGIBLE',
    highImpact: true,
    description: 'Storefront category hierarchy. Unlinked or reset-scoped categories are removed cleanly.',
  },
  {
    key: 'brands',
    label: 'Brands',
    group: 'Catalog',
    eligibility: 'ELIGIBLE',
    highImpact: true,
    description: 'Product brand records.',
  },
  {
    key: 'inventory_records',
    label: 'Inventory Records',
    group: 'Catalog',
    eligibility: 'ELIGIBLE',
    highImpact: true,
    description: 'Warehouse stock levels and stock movement ledger entries.',
  },
  {
    key: 'orders',
    label: 'Orders (Non-Completed)',
    group: 'Sales & Orders',
    eligibility: 'PROTECTED_PARTIAL',
    highImpact: true,
    description: 'Only draft/pending/cancelled unpaid orders can be reset. Paid, invoiced, or delivered orders are strictly retained.',
  },
  {
    key: 'order_items',
    label: 'Order Items (Non-Completed)',
    group: 'Sales & Orders',
    eligibility: 'PROTECTED_PARTIAL',
    highImpact: true,
    description: 'Line items belonging only to resettable unpaid/cancelled orders. Historical order snapshots are retained.',
  },
  {
    key: 'customers',
    label: 'Customers',
    group: 'Customers',
    eligibility: 'PROTECTED_PARTIAL',
    highImpact: true,
    description: 'Customer profiles. Customers with paid/completed orders retain anonymized order references.',
  },
  {
    key: 'customer_addresses',
    label: 'Customer Addresses',
    group: 'Customers',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Saved customer shipping addresses.',
  },
  {
    key: 'coupons',
    label: 'Coupons',
    group: 'Marketing',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Promotional offers and coupon codes.',
  },
  {
    key: 'banners',
    label: 'Banners',
    group: 'Marketing',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Homepage hero and promotional banners.',
  },
  {
    key: 'marketing_content',
    label: 'Marketing Content',
    group: 'Marketing',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Marketing campaigns and scheduled promotional assets.',
  },
  {
    key: 'reviews',
    label: 'Reviews',
    group: 'Engagement',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Customer product reviews and ratings.',
  },
  {
    key: 'wishlists',
    label: 'Wishlists',
    group: 'Engagement',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Customer saved wishlist items.',
  },
  {
    key: 'cart_data',
    label: 'Cart Data',
    group: 'Temporary',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Active and abandoned shopping carts and cart line items.',
  },
  {
    key: 'notifications',
    label: 'Notifications',
    group: 'Temporary',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'In-app and push notification records.',
  },
  {
    key: 'temporary_data',
    label: 'Temporary Data',
    group: 'Temporary',
    eligibility: 'ELIGIBLE',
    highImpact: false,
    description: 'Expired sessions, used/expired password reset tokens, and anonymous guest carts.',
  },
];

const CATEGORY_MAP = Object.fromEntries(DATA_RESET_CATEGORIES.map((c) => [c.key, c]));

const PROTECTED_ORDER_STATUSES = ['DELIVERED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'RETURNED', 'REFUNDED'];
const PROTECTED_PAYMENT_STATUSES = ['PAID', 'REFUNDED'];

module.exports = {
  CONFIRMATION_PHRASE,
  RESET_SCOPES,
  DATA_RESET_CATEGORIES,
  CATEGORY_MAP,
  PROTECTED_ORDER_STATUSES,
  PROTECTED_PAYMENT_STATUSES,
};
