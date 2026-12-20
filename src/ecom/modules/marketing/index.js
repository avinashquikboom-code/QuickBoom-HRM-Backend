const marketingRoutes = require('./routes/marketing.routes');
const marketingService = require('./services/marketing.service');
const marketingConstants = require('./constants/marketing.constants');

const adminCampaignsRoutes = require('./campaigns/routes/admin.campaigns.routes');
const publicCampaignsRoutes = require('./campaigns/routes/public.campaigns.routes');
const campaignsService = require('./campaigns/services/campaigns.service');

const adminNotificationsRoutes = require('./notifications/routes/notifications.routes');
const notificationsService = require('./notifications/services/notifications.service');
const { startMarketingScheduler, stopMarketingScheduler } = require('./notifications/jobs/marketingScheduler');

const adminTemplatesRoutes = require('./templates/routes/templates.routes');
const templatesService = require('./templates/services/templates.service');

const registerRoutes = (apiRouter) => {
  apiRouter.use('/marketing', marketingRoutes);
  apiRouter.use('/marketing/campaigns', publicCampaignsRoutes);
  apiRouter.use('/admin/marketing/campaigns', adminCampaignsRoutes);
  apiRouter.use('/admin/marketing/notifications', adminNotificationsRoutes);
  apiRouter.use('/admin/marketing/templates', adminTemplatesRoutes);
};

module.exports = {
  registerRoutes,
  router: marketingRoutes,
  services: {
    ...marketingService,
    campaigns: campaignsService,
    notifications: notificationsService,
    templates: templatesService,
    startMarketingScheduler,
    stopMarketingScheduler,
  },
  constants: marketingConstants,
};
