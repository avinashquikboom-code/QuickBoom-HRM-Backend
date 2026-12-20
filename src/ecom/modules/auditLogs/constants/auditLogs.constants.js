const AUDIT_STATUSES = {
  SUCCESS: 'SUCCESS',
  FAILURE: 'FAILURE',
};

const AUDIT_MODULES = [
  'Authentication',
  'Users & Roles',
  'Products',
  'Categories & Brands',
  'Orders',
  'Inventory',
  'Marketing',
  'Customers',
  'Integrations',
  'Data Reset',
  'Settings',
  'Audit Logs',
];

const SORTABLE_FIELDS = ['createdAt', 'module', 'action', 'status', 'actorNameSnapshot'];

module.exports = {
  AUDIT_STATUSES,
  AUDIT_MODULES,
  SORTABLE_FIELDS,
};
