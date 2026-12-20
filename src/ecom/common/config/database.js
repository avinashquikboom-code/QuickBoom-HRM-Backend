const { Pool } = require('pg');
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('../../generated/prisma');
const env = require('./environment');
const logger = require('../utils/logger');

const connectionString = process.env.ECOM_DATABASE_URL || env.databaseUrl || 'postgresql://postgres:postgres@localhost:5432/hopkid?schema=public';
if (!env.databaseUrl) {
  logger.warn('DATABASE_URL is not set; using default placeholder connection string');
}

const pool = new Pool({
  connectionString,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
  statement_timeout: 20000,
});

pool.on('error', (err) => {
  logger.error('Unexpected PostgreSQL pool error', { error: err.message });
});

const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({
  adapter,
  log: env.env === 'development' ? ['warn', 'error'] : ['error'],
});

const checkDatabaseHealth = async () => {
  if (!pool) return { connected: false, reason: 'DATABASE_URL not configured' };
  const start = Date.now();
  await pool.query('SELECT 1');
  return { connected: true, latencyMs: Date.now() - start };
};

module.exports = {
  pool,
  prisma,
  checkDatabaseHealth,
};
