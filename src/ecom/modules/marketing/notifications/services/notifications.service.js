const { prisma } = require('../../../../common/config/database');
const AppError = require('../../../../common/utils/appError');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');
const { renderTemplateText } = require('../../templates/services/templates.service');
const { sendEmailMessage, sendPushMessages } = require('../providers/notificationProviders');

const NOTIFICATION_INCLUDE = {
  channels: { include: { template: { select: { id: true, name: true } } } },
  _count: { select: { recipients: true, deliveryLogs: true } },
};

const maskEmail = (email) => {
  if (!email) return null;
  const [user, domain] = String(email).split('@');
  if (!domain) return '***';
  return `${user.slice(0, 2)}***@${domain}`;
};

const getStats = async () => {
  const [total, scheduled, sent, failed, deliveredRecipients, failedRecipients, openedRecipients, clickedRecipients] =
    await Promise.all([
      prisma.notificationCampaign.count(),
      prisma.notificationCampaign.count({ where: { status: 'SCHEDULED' } }),
      prisma.notificationCampaign.count({ where: { status: { in: ['SENT', 'PARTIALLY_FAILED'] } } }),
      prisma.notificationCampaign.count({ where: { status: 'FAILED' } }),
      prisma.notificationRecipient.count({ where: { deliveredAt: { not: null } } }),
      prisma.notificationRecipient.count({ where: { OR: [{ emailStatus: 'FAILED' }, { pushStatus: 'FAILED' }] } }),
      prisma.notificationRecipient.count({ where: { openedAt: { not: null } } }),
      prisma.notificationRecipient.count({ where: { clickedAt: { not: null } } }),
    ]);

  return {
    totalNotifications: total,
    sent,
    delivered: deliveredRecipients,
    failed: failed + failedRecipients,
    scheduled,
    opened: openedRecipients,
    clicked: clickedRecipients,
  };
};

const listNotifications = async (query = {}) => {
  const { page, limit, skip } = parsePagination(query);
  const where = {};
  if (query.status && query.status !== 'ALL') where.status = query.status;
  if (query.channelType) where.channelType = query.channelType;
  if (query.startDate || query.endDate) {
    where.createdAt = {};
    if (query.startDate) where.createdAt.gte = new Date(query.startDate);
    if (query.endDate) where.createdAt.lte = new Date(query.endDate);
  }
  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim();
    where.OR = [
      { name: { contains: q, mode: 'insensitive' } },
      { description: { contains: q, mode: 'insensitive' } },
    ];
  }

  const [items, total] = await Promise.all([
    prisma.notificationCampaign.findMany({
      where,
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: NOTIFICATION_INCLUDE,
    }),
    prisma.notificationCampaign.count({ where }),
  ]);

  // Attach summary counts per campaign
  const enriched = await Promise.all(
    items.map(async (c) => {
      const [sentCount, deliveredCount, failedCount] = await Promise.all([
        prisma.notificationRecipient.count({ where: { notificationCampaignId: c.id, sentAt: { not: null } } }),
        prisma.notificationRecipient.count({ where: { notificationCampaignId: c.id, deliveredAt: { not: null } } }),
        prisma.notificationRecipient.count({
          where: { notificationCampaignId: c.id, OR: [{ emailStatus: 'FAILED' }, { pushStatus: 'FAILED' }] },
        }),
      ]);
      return { ...c, sentCount, deliveredCount, failedCount };
    })
  );

  return { items: enriched, meta: buildPaginationMeta({ total, page, limit }) };
};

const getNotificationById = async (id) => {
  const item = await prisma.notificationCampaign.findUnique({
    where: { id },
    include: NOTIFICATION_INCLUDE,
  });
  if (!item) throw new AppError('Notification campaign not found', 404);
  return item;
};

const createNotification = async (payload, userId) => {
  const idempotencyKey = payload.idempotencyKey || `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const created = await prisma.notificationCampaign.create({
    data: {
      name: payload.name,
      description: payload.description || null,
      notificationType: payload.notificationType || 'PROMOTIONAL',
      channelType: payload.channelType || 'EMAIL',
      audienceType: payload.audienceType || 'ALL_ELIGIBLE',
      audienceConditions: payload.audienceConditions || {},
      status: 'DRAFT',
      scheduledAt: payload.scheduledAt ? new Date(payload.scheduledAt) : null,
      timezone: payload.timezone || 'Asia/Kolkata',
      idempotencyKey,
      createdById: userId || null,
      channels: {
        create: (payload.channels || []).map((ch) => ({
          channel: ch.channel,
          subject: ch.subject || null,
          title: ch.title || null,
          body: ch.body,
          htmlBody: ch.htmlBody || null,
          imageUrl: ch.imageUrl || null,
          deepLink: ch.deepLink || null,
          clickAction: ch.clickAction || null,
          customData: ch.customData || {},
          templateId: ch.templateId || null,
        })),
      },
    },
    include: NOTIFICATION_INCLUDE,
  });

  await auditLogService.record({
    actorId: userId,
    action: 'CREATE',
    module: 'Marketing',
    description: `Created notification "${created.name}" (${created.channelType})`,
    targetEntity: 'NotificationCampaign',
    targetId: created.id,
  });

  return created;
};

const updateNotification = async (id, payload, userId) => {
  const existing = await getNotificationById(id);
  if (!['DRAFT', 'SCHEDULED'].includes(existing.status)) {
    throw new AppError(`Cannot edit notification in ${existing.status} status`, 400);
  }

  const updated = await prisma.$transaction(async (tx) => {
    if (payload.channels) {
      await tx.notificationChannel.deleteMany({ where: { notificationCampaignId: id } });
    }
    return tx.notificationCampaign.update({
      where: { id },
      data: {
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.description !== undefined ? { description: payload.description || null } : {}),
        ...(payload.notificationType !== undefined ? { notificationType: payload.notificationType } : {}),
        ...(payload.channelType !== undefined ? { channelType: payload.channelType } : {}),
        ...(payload.audienceType !== undefined ? { audienceType: payload.audienceType } : {}),
        ...(payload.audienceConditions !== undefined ? { audienceConditions: payload.audienceConditions } : {}),
        ...(payload.scheduledAt !== undefined ? { scheduledAt: payload.scheduledAt ? new Date(payload.scheduledAt) : null } : {}),
        ...(payload.timezone !== undefined ? { timezone: payload.timezone } : {}),
        ...(payload.channels
          ? {
              channels: {
                create: payload.channels.map((ch) => ({
                  channel: ch.channel,
                  subject: ch.subject || null,
                  title: ch.title || null,
                  body: ch.body,
                  htmlBody: ch.htmlBody || null,
                  imageUrl: ch.imageUrl || null,
                  deepLink: ch.deepLink || null,
                  clickAction: ch.clickAction || null,
                  customData: ch.customData || {},
                  templateId: ch.templateId || null,
                })),
              },
            }
          : {}),
      },
      include: NOTIFICATION_INCLUDE,
    });
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Updated notification "${updated.name}"`,
    targetEntity: 'NotificationCampaign',
    targetId: id,
  });

  return updated;
};

const resolveAudienceCustomers = async (audienceType, conditions = {}) => {
  const where = { deletedAt: null, isActive: true };
  const now30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  if (audienceType === 'SPECIFIC_CUSTOMERS' && Array.isArray(conditions.customerIds) && conditions.customerIds.length > 0) {
    where.id = { in: conditions.customerIds };
  } else if (audienceType === 'NEW_CUSTOMERS') {
    where.createdAt = { gte: now30d };
  } else if (audienceType === 'INACTIVE_CUSTOMERS') {
    where.isActive = false;
  }

  const customers = await prisma.customer.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      email: true,
      userId: true,
      orders: { select: { id: true, status: true } },
    },
    take: 1000,
  });

  if (audienceType === 'REPEAT_CUSTOMERS') {
    return customers.filter((c) => c.orders.filter((o) => !['CANCELLED', 'REFUNDED'].includes(o.status)).length > 1);
  }
  if (audienceType === 'WITH_ORDERS') {
    return customers.filter((c) => c.orders.length > 0);
  }
  return customers;
};

const executeNotificationDispatch = async (campaignId, userId) => {
  const campaign = await getNotificationById(campaignId);
  if (['SENT', 'CANCELLED', 'PROCESSING'].includes(campaign.status)) {
    throw new AppError(`Notification in ${campaign.status} status cannot be dispatched`, 400);
  }

  // Claim job atomically to prevent duplicate execution
  const claimed = await prisma.notificationCampaign.updateMany({
    where: { id: campaignId, status: { in: ['DRAFT', 'SCHEDULED', 'FAILED', 'PARTIALLY_FAILED'] } },
    data: { status: 'PROCESSING', sentAt: new Date() },
  });
  if (claimed.count === 0) {
    throw new AppError('Notification is already being processed or sent', 409);
  }

  const customers = await resolveAudienceCustomers(campaign.audienceType, campaign.audienceConditions);
  const emailChannel = campaign.channels.find((c) => c.channel === 'EMAIL' || c.channel === 'BOTH');
  const pushChannel = campaign.channels.find((c) => c.channel === 'PUSH' || c.channel === 'BOTH');

  let successCount = 0;
  let failureCount = 0;

  for (const cust of customers) {
    const existingRec = await prisma.notificationRecipient.findFirst({
      where: { notificationCampaignId: campaignId, customerId: cust.id },
    });
    if (existingRec && existingRec.sentAt) continue; // Idempotent recipient skip

    const recipient =
      existingRec ||
      (await prisma.notificationRecipient.create({
        data: { notificationCampaignId: campaignId, customerId: cust.id },
      }));

    let emailStatus = null;
    let pushStatus = null;
    let providerMessageId = null;
    let failureReason = null;

    if ((campaign.channelType === 'EMAIL' || campaign.channelType === 'BOTH') && emailChannel) {
      const renderedSubject = renderTemplateText(emailChannel.subject || campaign.name, { customer_name: cust.fullName });
      const renderedBody = renderTemplateText(emailChannel.body, { customer_name: cust.fullName });
      const res = await sendEmailMessage({
        to: cust.email,
        subject: renderedSubject,
        text: renderedBody,
        html: emailChannel.htmlBody ? renderTemplateText(emailChannel.htmlBody, { customer_name: cust.fullName }) : undefined,
      });
      emailStatus = res.status;
      if (res.ok) {
        providerMessageId = res.providerMessageId;
        successCount += 1;
      } else {
        failureReason = res.failureReason;
        failureCount += 1;
      }
      await prisma.notificationDeliveryLog.create({
        data: {
          notificationCampaignId: campaignId,
          recipientId: recipient.id,
          channel: 'EMAIL',
          providerMessageId: res.providerMessageId || null,
          status: res.status,
          failureReason: res.failureReason || null,
        },
      });
    }

    if ((campaign.channelType === 'PUSH' || campaign.channelType === 'BOTH') && pushChannel) {
      const sessions = cust.userId
        ? await prisma.userSession.findMany({
            where: { userId: cust.userId, revokedAt: null, fcmToken: { not: null } },
            select: { fcmToken: true },
          })
        : [];
      const tokens = Array.from(new Set(sessions.map((s) => s.fcmToken).filter(Boolean)));
      const renderedTitle = renderTemplateText(pushChannel.title || campaign.name, { customer_name: cust.fullName });
      const renderedBody = renderTemplateText(pushChannel.body, { customer_name: cust.fullName });

      // Also persist in-app notification for the user if linked
      if (cust.userId) {
        await prisma.notification
          .create({
            data: {
              userId: cust.userId,
              title: renderedTitle,
              body: renderedBody,
              type: campaign.notificationType || 'PROMOTIONAL',
              data: { campaignId, deepLink: pushChannel.deepLink || '' },
            },
          })
          .catch(() => {});
      }

      const pushRes = await sendPushMessages({
        tokens,
        title: renderedTitle,
        body: renderedBody,
        imageUrl: pushChannel.imageUrl,
        data: {
          campaignId,
          deepLink: pushChannel.deepLink || '',
          clickAction: pushChannel.clickAction || '',
          ...(pushChannel.customData || {}),
        },
      });

      pushStatus = pushRes.ok ? 'SENT' : 'FAILED';
      const firstSuccess = pushRes.results.find((r) => r.ok);
      if (pushRes.ok) {
        providerMessageId = providerMessageId || firstSuccess?.providerMessageId || null;
        successCount += 1;
      } else {
        failureReason = failureReason || pushRes.failureReason || pushRes.results[0]?.failureReason || 'Push failed';
        failureCount += 1;
      }

      await prisma.notificationDeliveryLog.create({
        data: {
          notificationCampaignId: campaignId,
          recipientId: recipient.id,
          channel: 'PUSH',
          providerMessageId: firstSuccess?.providerMessageId || null,
          status: pushStatus,
          failureReason: pushRes.ok ? null : failureReason,
        },
      });
    }

    await prisma.notificationRecipient.update({
      where: { id: recipient.id },
      data: {
        emailStatus,
        pushStatus,
        providerMessageId,
        failureReason,
        sentAt: emailStatus === 'SENT' || pushStatus === 'SENT' ? new Date() : null,
      },
    });
  }

  let finalStatus = 'SENT';
  if (customers.length === 0) {
    finalStatus = 'SENT';
  } else if (successCount === 0 && failureCount > 0) {
    finalStatus = 'FAILED';
  } else if (successCount > 0 && failureCount > 0) {
    finalStatus = 'PARTIALLY_FAILED';
  }

  const updated = await prisma.notificationCampaign.update({
    where: { id: campaignId },
    data: {
      status: finalStatus,
      completedAt: new Date(),
      ...(finalStatus === 'FAILED' && campaign.retryCount < campaign.maxRetries
        ? {
            retryCount: { increment: 1 },
            nextRetryAt: new Date(Date.now() + Math.pow(2, campaign.retryCount) * 60 * 1000),
          }
        : {}),
    },
    include: NOTIFICATION_INCLUDE,
  });

  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'CREATE',
      module: 'Marketing',
      description: `Dispatched notification "${updated.name}" (${finalStatus}: ${successCount} sent, ${failureCount} failed)`,
      targetEntity: 'NotificationCampaign',
      targetId: campaignId,
    });
  }

  return updated;
};

const scheduleNotification = async (id, { scheduledAt, timezone }, userId) => {
  const existing = await getNotificationById(id);
  if (!['DRAFT', 'SCHEDULED'].includes(existing.status)) {
    throw new AppError(`Cannot schedule notification in ${existing.status} status`, 400);
  }
  const dt = new Date(scheduledAt);
  if (Number.isNaN(dt.getTime()) || dt <= new Date()) {
    throw new AppError('Scheduled time must be a valid future date/time', 400);
  }
  const updated = await prisma.notificationCampaign.update({
    where: { id },
    data: {
      status: 'SCHEDULED',
      scheduledAt: dt,
      timezone: timezone || existing.timezone,
    },
    include: NOTIFICATION_INCLUDE,
  });

  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Scheduled notification "${updated.name}" for ${dt.toISOString()}`,
    targetEntity: 'NotificationCampaign',
    targetId: id,
  });
  return updated;
};

const cancelNotification = async (id, userId) => {
  const existing = await getNotificationById(id);
  if (!['DRAFT', 'SCHEDULED'].includes(existing.status)) {
    throw new AppError(`Cannot cancel notification in ${existing.status} status`, 400);
  }
  const updated = await prisma.notificationCampaign.update({
    where: { id },
    data: { status: 'CANCELLED' },
    include: NOTIFICATION_INCLUDE,
  });
  await auditLogService.record({
    actorId: userId,
    action: 'UPDATE',
    module: 'Marketing',
    description: `Cancelled notification "${updated.name}"`,
    targetEntity: 'NotificationCampaign',
    targetId: id,
  });
  return updated;
};

const duplicateNotification = async (id, userId) => {
  const existing = await getNotificationById(id);
  return createNotification(
    {
      name: `${existing.name} (Copy)`,
      description: existing.description,
      notificationType: existing.notificationType,
      channelType: existing.channelType,
      audienceType: existing.audienceType,
      audienceConditions: existing.audienceConditions,
      timezone: existing.timezone,
      channels: existing.channels.map((ch) => ({
        channel: ch.channel,
        subject: ch.subject,
        title: ch.title,
        body: ch.body,
        htmlBody: ch.htmlBody,
        imageUrl: ch.imageUrl,
        deepLink: ch.deepLink,
        clickAction: ch.clickAction,
        customData: ch.customData,
        templateId: ch.templateId,
      })),
    },
    userId
  );
};

const getRecipients = async (id, query = {}) => {
  await getNotificationById(id);
  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    prisma.notificationRecipient.findMany({
      where: { notificationCampaignId: id },
      skip,
      take: limit,
    }),
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id } }),
  ]);

  const customerIds = items.map((r) => r.customerId);
  const customers = await prisma.customer.findMany({
    where: { id: { in: customerIds } },
    select: { id: true, fullName: true, email: true },
  });
  const custMap = new Map(customers.map((c) => [c.id, c]));

  const masked = items.map((r) => {
    const c = custMap.get(r.customerId);
    return {
      ...r,
      customerName: c?.fullName || 'Customer',
      maskedEmail: maskEmail(c?.email),
    };
  });

  return { items: masked, meta: buildPaginationMeta({ total, page, limit }) };
};

const getDeliveryLogs = async (id, query = {}) => {
  await getNotificationById(id);
  const { page, limit, skip } = parsePagination(query);
  const [items, total] = await Promise.all([
    prisma.notificationDeliveryLog.findMany({
      where: { notificationCampaignId: id },
      skip,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.notificationDeliveryLog.count({ where: { notificationCampaignId: id } }),
  ]);
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getAnalytics = async (id) => {
  const campaign = await getNotificationById(id);
  const [totalRecipients, sent, delivered, failed, opened, clicked] = await Promise.all([
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id } }),
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id, sentAt: { not: null } } }),
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id, deliveredAt: { not: null } } }),
    prisma.notificationRecipient.count({
      where: { notificationCampaignId: id, OR: [{ emailStatus: 'FAILED' }, { pushStatus: 'FAILED' }] },
    }),
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id, openedAt: { not: null } } }),
    prisma.notificationRecipient.count({ where: { notificationCampaignId: id, clickedAt: { not: null } } }),
  ]);

  return {
    campaign,
    totalRecipients,
    accepted: sent,
    delivered,
    failed,
    opened,
    clicked,
    openRate: sent > 0 ? Number(((opened / sent) * 100).toFixed(2)) : 0,
    clickRate: sent > 0 ? Number(((clicked / sent) * 100).toFixed(2)) : 0,
  };
};

const exportNotificationsCsv = async (query = {}, userId) => {
  const { items } = await listNotifications({ ...query, page: 1, limit: 5000 });
  await auditLogService.record({
    actorId: userId,
    action: 'EXPORT',
    module: 'Marketing',
    description: `Exported ${items.length} notification campaigns to CSV`,
    targetEntity: 'NotificationCampaign',
  });
  const headers = ['ID', 'Name', 'Channel', 'Audience', 'Status', 'Sent', 'Delivered', 'Failed', 'Scheduled At', 'Created At'];
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = items.map((n) => [
    n.id,
    n.name,
    n.channelType,
    n.audienceType,
    n.status,
    n.sentCount,
    n.deliveredCount,
    n.failedCount,
    n.scheduledAt ? new Date(n.scheduledAt).toISOString() : '',
    new Date(n.createdAt).toISOString(),
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
};

module.exports = {
  getStats,
  listNotifications,
  getNotificationById,
  createNotification,
  updateNotification,
  executeNotificationDispatch,
  scheduleNotification,
  cancelNotification,
  duplicateNotification,
  getRecipients,
  getDeliveryLogs,
  getAnalytics,
  exportNotificationsCsv,
};
