const { prisma } = require('../../../common/config/database');
const auditLogService = require('../../../common/audit/auditLog.service');

const findAllConfigs = () =>
  prisma.integrationConfig.findMany({
    orderBy: { provider: 'asc' },
  });

const findByProvider = (provider) =>
  prisma.integrationConfig.findUnique({
    where: { provider },
  });

const upsertConfig = (provider, data) =>
  prisma.integrationConfig.upsert({
    where: { provider },
    create: { provider, ...data },
    update: data,
  });

const recordAudit = ({ actorId, action, metadata }) =>
  auditLogService.record({
    actorId: actorId || null,
    action,
    module: 'Integrations',
    entityType: 'IntegrationConfig',
    entityId: metadata?.provider || null,
    description: `${action} for ${metadata?.provider || 'provider'}${metadata?.result ? ` (${metadata.result})` : ''}`,
    metadata: metadata || {},
    status: metadata?.result === 'FAILED' ? 'FAILURE' : 'SUCCESS',
  });

const findProviderAuditLogs = (provider, limit = 10) =>
  prisma.auditLog.findMany({
    where: {
      action: { startsWith: 'INTEGRATION_' },
      metadata: { path: ['provider'], equals: provider },
    },
    orderBy: { createdAt: 'desc' },
    take: limit,
  });

module.exports = {
  findAllConfigs,
  findByProvider,
  upsertConfig,
  recordAudit,
  findProviderAuditLogs,
};
