const DEFAULT_PAYMENT_METHODS = [
  { code: 'UPI', displayName: 'UPI (GPay, PhonePe, Paytm)', description: 'Instant UPI QR and intent payments', isEnabled: true, isSupported: true, displayOrder: 1 },
  { code: 'CREDIT_CARD', displayName: 'Credit Card', description: 'Visa, Mastercard, RuPay, Amex', isEnabled: true, isSupported: true, displayOrder: 2 },
  { code: 'DEBIT_CARD', displayName: 'Debit Card', description: 'All major Indian bank debit cards', isEnabled: true, isSupported: true, displayOrder: 3 },
  { code: 'NET_BANKING', displayName: 'Net Banking', description: '50+ supported Indian banks', isEnabled: true, isSupported: true, displayOrder: 4 },
  { code: 'WALLET', displayName: 'Wallets', description: 'Paytm, Amazon Pay, PhonePe Wallet', isEnabled: false, isSupported: true, displayOrder: 5 },
  { code: 'COD', displayName: 'Cash on Delivery', description: 'Pay cash or UPI at doorstep', isEnabled: true, isSupported: true, displayOrder: 6 },
  { code: 'ONLINE_GATEWAY', displayName: 'Online Payment Gateway', description: 'Hosted Razorpay checkout', isEnabled: true, isSupported: true, displayOrder: 7 },
];

const DEFAULT_GATEWAYS = [
  { code: 'razorpay', name: 'Razorpay', isEnabled: false, mode: 'test', status: 'NOT_CONFIGURED' },
];

const DEFAULT_SHIPPING_METHODS = [
  { code: 'STANDARD', name: 'Standard Delivery', description: 'Reliable ground delivery across India', charge: 49, estimatedDeliveryTime: '3-5 business days', isActive: true },
  { code: 'EXPRESS', name: 'Express Delivery', description: 'Priority air dispatch for faster arrival', charge: 149, estimatedDeliveryTime: '1-2 business days', isActive: true },
  { code: 'STORE_PICKUP', name: 'Store Pickup', description: 'Collect from nearest Hopkid retail store', charge: 0, estimatedDeliveryTime: 'Same day / Next day', isActive: false },
  { code: 'FREE_SHIPPING', name: 'Free Shipping', description: 'Zero delivery fee on eligible orders', charge: 0, estimatedDeliveryTime: '4-6 business days', isActive: true },
];

const DEFAULT_COURIER_PARTNERS = [
  {
    code: 'shiprocket',
    name: 'Shiprocket',
    isEnabled: false,
    mode: 'test',
    status: 'NOT_CONFIGURED',
    supportedServices: ['Surface', 'Air Express', 'COD', 'Reverse Pickup'],
  },
];

const INDIAN_STATE_CODES = [
  { code: '27', name: 'Maharashtra' },
  { code: '07', name: 'Delhi' },
  { code: '29', name: 'Karnataka' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '24', name: 'Gujarat' },
  { code: '36', name: 'Telangana' },
  { code: '19', name: 'West Bengal' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '08', name: 'Rajasthan' },
  { code: '06', name: 'Haryana' },
  { code: '32', name: 'Kerala' },
  { code: '23', name: 'Madhya Pradesh' },
];

module.exports = {
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_GATEWAYS,
  DEFAULT_SHIPPING_METHODS,
  DEFAULT_COURIER_PARTNERS,
  INDIAN_STATE_CODES,
};
