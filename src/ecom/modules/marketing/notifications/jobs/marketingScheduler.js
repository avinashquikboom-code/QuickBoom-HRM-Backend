const { prisma } = require('../../../../common/config/database');
const logger = require('../../../../common/utils/logger');
const campaignsService = require('../../campaigns/services/campaigns.service');
const bannersService = require('../../../ecommerce/banners/services/banners.service');
const notificationsService = require('../services/notifications.service');

let timer = null;
let running = false;

const runTick = async () => {
  if (running) return;
  running = true;
  try {
    // 1. Activate/expire marketing campaigns & banners
    await campaignsService.syncScheduledAndExpiredCampaigns();
    await bannersService.syncBannerStatuses();

    // 2. Dispatch due scheduled notifications & eligible retries
    const now = new Date();
    const due = await prisma.notificationCampaign.findMany({
      where: {
        OR: [
          { status: 'SCHEDULED', scheduledAt: { lte: now } },
          { status: 'FAILED', nextRetryAt: { lte: now } },
        ],
      },
      select: { id: true },
      take: 10,
    });

    for (const job of due) {
      await notificationsService.executeNotificationDispatch(job.id, null).catch((err) => {
        logger.warn('Scheduled notification dispatch failed', { id: job.id, error: err.message });
      });
    }
  } catch (err) {
    logger.warn('Marketing scheduler tick error', { error: err.message });
  } finally {
    running = false;
  }
};

const startMarketingScheduler = () => {
  if (timer) return;
  timer = setInterval(runTick, 30 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  logger.info('Marketing scheduler started (30s interval)');
};

const stopMarketingScheduler = () => {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
};

module.exports = {
  runTick,
  startMarketingScheduler,
  stopMarketingScheduler,
};
