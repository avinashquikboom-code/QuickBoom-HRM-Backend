const INTEGRATION_CATEGORIES = [
  { id: 'PAYMENT', label: 'Payment Gateways' },
  { id: 'SHIPPING', label: 'Shipping & Logistics' },
  { id: 'CLOUD_STORAGE', label: 'Cloud Storage' },
  { id: 'NOTIFICATIONS', label: 'Notifications & Email' },
  { id: 'ANALYTICS', label: 'Analytics' },
  { id: 'SOCIAL_MARKETING', label: 'Social & Marketing' },
  { id: 'AI_SERVICES', label: 'AI Services' },
];

const INTEGRATION_PROVIDERS = [
  {
    provider: 'razorpay',
    category: 'PAYMENT',
    displayName: 'Razorpay',
    description: 'Accept UPI, cards, netbanking, and wallets for Hopkid storefront and app orders.',
    supportsEnvironment: true,
    fields: [
      { key: 'keyId', label: 'Key ID', type: 'text', required: true, secret: false, placeholder: 'rzp_test_xxxxxxxxxxxx' },
      { key: 'secretKey', label: 'Key Secret', type: 'password', required: true, secret: true, placeholder: 'Enter Razorpay Key Secret' },
      { key: 'webhookSecret', label: 'Webhook Secret', type: 'password', required: false, secret: true, placeholder: 'Enter Webhook Secret' },
    ],
  },
  {
    provider: 'shiprocket',
    category: 'SHIPPING',
    displayName: 'Shiprocket',
    description: 'Automated courier aggregation, AWB generation, and live shipment tracking.',
    supportsEnvironment: true,
    fields: [
      { key: 'email', label: 'API User Email', type: 'text', required: true, secret: false, placeholder: 'api@hopkid.in' },
      { key: 'password', label: 'API User Password', type: 'password', required: true, secret: true, placeholder: 'Enter Shiprocket API password' },
      { key: 'webhookToken', label: 'Webhook Token', type: 'password', required: false, secret: true, placeholder: 'Optional webhook verification token' },
      { key: 'pickupLocation', label: 'Default Pickup Location', type: 'text', required: false, secret: false, placeholder: 'Primary Warehouse' },
    ],
  },
  {
    provider: 'aws_s3',
    category: 'CLOUD_STORAGE',
    displayName: 'AWS S3',
    description: 'Store product images, banners, and invoice assets in Amazon S3.',
    supportsEnvironment: false,
    fields: [
      { key: 'bucket', label: 'Bucket Name', type: 'text', required: true, secret: false, placeholder: 'hopkid-media-prod' },
      { key: 'region', label: 'AWS Region', type: 'text', required: true, secret: false, placeholder: 'ap-south-1' },
      { key: 'accessKeyId', label: 'Access Key ID', type: 'password', required: true, secret: true, placeholder: 'AKIA...' },
      { key: 'secretAccessKey', label: 'Secret Access Key', type: 'password', required: true, secret: true, placeholder: 'Enter AWS Secret Access Key' },
      {
        key: 'accessMode',
        label: 'Bucket Access Mode',
        type: 'select',
        required: true,
        secret: false,
        options: [
          { value: 'public', label: 'Public Read (CDN / Storefront)' },
          { value: 'private', label: 'Private (Presigned URLs)' },
        ],
      },
      { key: 'publicUrl', label: 'Public CDN / Base URL', type: 'text', required: false, secret: false, placeholder: 'https://cdn.hopkid.in' },
    ],
  },
  {
    provider: 'cloudinary',
    category: 'CLOUD_STORAGE',
    displayName: 'Cloudinary',
    description: 'Image optimization, resizing, and kids fashion media transformations.',
    supportsEnvironment: false,
    fields: [
      { key: 'cloudName', label: 'Cloud Name', type: 'text', required: true, secret: false, placeholder: 'hopkid' },
      { key: 'apiKey', label: 'API Key', type: 'text', required: true, secret: false, placeholder: 'Cloudinary API Key' },
      { key: 'apiSecret', label: 'API Secret', type: 'password', required: true, secret: true, placeholder: 'Enter Cloudinary API Secret' },
      { key: 'folder', label: 'Default Folder', type: 'text', required: false, secret: false, placeholder: 'hopkid/products' },
    ],
  },
  {
    provider: 'firebase_fcm',
    category: 'NOTIFICATIONS',
    displayName: 'Firebase Cloud Messaging',
    description: 'Push notifications for Customer App, Delivery App, and Admin alerts.',
    supportsEnvironment: false,
    fields: [
      { key: 'projectId', label: 'Firebase Project ID', type: 'text', required: true, secret: false, placeholder: 'hopkid-app' },
      { key: 'serviceAccountJson', label: 'Service Account JSON', type: 'textarea', required: true, secret: true, placeholder: 'Paste Firebase service account JSON' },
    ],
  },
  {
    provider: 'smtp',
    category: 'NOTIFICATIONS',
    displayName: 'Email SMTP',
    description: 'Transactional emails for order confirmations, password resets, and invoices.',
    supportsEnvironment: false,
    fields: [
      { key: 'host', label: 'SMTP Host', type: 'text', required: true, secret: false, placeholder: 'smtp.gmail.com' },
      { key: 'port', label: 'SMTP Port', type: 'number', required: true, secret: false, placeholder: '587' },
      { key: 'username', label: 'SMTP Username', type: 'text', required: true, secret: false, placeholder: 'no-reply@hopkid.in' },
      { key: 'password', label: 'SMTP Password', type: 'password', required: true, secret: true, placeholder: 'Enter SMTP password or app key' },
      {
        key: 'encryption',
        label: 'Encryption',
        type: 'select',
        required: true,
        secret: false,
        options: [
          { value: 'TLS', label: 'TLS (STARTTLS - 587)' },
          { value: 'SSL', label: 'SSL (465)' },
          { value: 'NONE', label: 'None (25)' },
        ],
      },
      { key: 'senderEmail', label: 'Sender Email', type: 'text', required: true, secret: false, placeholder: 'Hopkid <no-reply@hopkid.in>' },
    ],
  },
  {
    provider: 'google_analytics',
    category: 'ANALYTICS',
    displayName: 'Google Analytics (GA4)',
    description: 'Track storefront traffic, product views, and checkout conversion events.',
    supportsEnvironment: false,
    fields: [
      { key: 'measurementId', label: 'Measurement ID', type: 'text', required: true, secret: false, placeholder: 'G-XXXXXXXXXX' },
      { key: 'apiSecret', label: 'Measurement Protocol API Secret', type: 'password', required: false, secret: true, placeholder: 'Optional server-side event secret' },
    ],
  },
  {
    provider: 'meta',
    category: 'SOCIAL_MARKETING',
    displayName: 'Meta Pixel & Conversions API',
    description: 'Sync catalog and conversion events with Meta Ads and Instagram Shopping.',
    supportsEnvironment: false,
    fields: [
      { key: 'pixelId', label: 'Meta Pixel ID', type: 'text', required: true, secret: false, placeholder: '123456789012345' },
      { key: 'accessToken', label: 'Conversions API Access Token', type: 'password', required: true, secret: true, placeholder: 'Enter Meta access token' },
    ],
  },
  {
    provider: 'whatsapp',
    category: 'SOCIAL_MARKETING',
    displayName: 'WhatsApp Business API',
    description: 'Send order updates, shipping alerts, and promotional messages via WhatsApp.',
    supportsEnvironment: false,
    fields: [
      { key: 'phoneNumberId', label: 'Phone Number ID', type: 'text', required: true, secret: false, placeholder: '102938475610293' },
      { key: 'businessAccountId', label: 'WABA ID', type: 'text', required: false, secret: false, placeholder: 'WhatsApp Business Account ID' },
      { key: 'accessToken', label: 'Permanent Access Token', type: 'password', required: true, secret: true, placeholder: 'Enter WhatsApp Cloud API token' },
    ],
  },
  {
    provider: 'openai',
    category: 'AI_SERVICES',
    displayName: 'OpenAI',
    description: 'AI product descriptions, SEO metadata generation, and smart search assistance.',
    supportsEnvironment: false,
    fields: [
      { key: 'model', label: 'Default Model', type: 'text', required: false, secret: false, placeholder: 'gpt-4o-mini' },
      { key: 'apiKey', label: 'API Key', type: 'password', required: true, secret: true, placeholder: 'sk-...' },
    ],
  },
  {
    provider: 'gemini',
    category: 'AI_SERVICES',
    displayName: 'Google Gemini',
    description: 'Multimodal catalog tagging, kids fashion recommendations, and support summaries.',
    supportsEnvironment: false,
    fields: [
      { key: 'model', label: 'Default Model', type: 'text', required: false, secret: false, placeholder: 'gemini-2.5-flash' },
      { key: 'apiKey', label: 'Gemini API Key', type: 'password', required: true, secret: true, placeholder: 'AIza...' },
    ],
  },
];

const PROVIDER_MAP = Object.fromEntries(INTEGRATION_PROVIDERS.map((p) => [p.provider, p]));

module.exports = {
  INTEGRATION_CATEGORIES,
  INTEGRATION_PROVIDERS,
  PROVIDER_MAP,
};
