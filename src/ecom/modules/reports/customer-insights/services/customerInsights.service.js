const { prisma } = require('../../../../common/config/database');
const { parsePagination, buildPaginationMeta } = require('../../../../common/utils/pagination');
const auditLogService = require('../../../../common/audit/auditLog.service');

const INACTIVITY_DAYS = 90;

const parseDateWindow = (query = {}) => {
  const now = new Date();
  const end = query.endDate ? new Date(query.endDate) : new Date(now);
  const start = query.startDate
    ? new Date(query.startDate)
    : new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);

  if (query.endDate && String(query.endDate).length <= 10) end.setHours(23, 59, 59, 999);
  if (query.startDate && String(query.startDate).length <= 10) start.setHours(0, 0, 0, 0);

  const durationMs = Math.max(end.getTime() - start.getTime(), 24 * 60 * 60 * 1000);
  const prevEnd = new Date(start.getTime() - 1);
  const prevStart = new Date(prevEnd.getTime() - durationMs);
  return { start, end, prevStart, prevEnd };
};

const pctChange = (curr, prev) => {
  if (!prev) return curr > 0 ? 100 : 0;
  return Number((((curr - prev) / prev) * 100).toFixed(1));
};

const maskPhone = (phone) => {
  if (!phone) return null;
  const s = String(phone);
  return s.length > 4 ? `${'*'.repeat(s.length - 4)}${s.slice(-4)}` : '****';
};

const maskEmail = (email) => {
  if (!email) return null;
  const [u, d] = String(email).split('@');
  if (!d) return '***';
  return `${u.slice(0, 2)}***@${d}`;
};

const loadCustomerProfiles = async (query = {}) => {
  const where = { deletedAt: null };
  if (query.customerStatus === 'ACTIVE') where.isActive = true;
  if (query.customerStatus === 'INACTIVE') where.isActive = false;
  if (query.city || query.state) {
    where.addresses = {
      some: {
        ...(query.city ? { city: { contains: query.city, mode: 'insensitive' } } : {}),
        ...(query.state ? { state: { contains: query.state, mode: 'insensitive' } } : {}),
      },
    };
  }

  const [customers, completedRefunds] = await Promise.all([
    prisma.customer.findMany({
      where,
      select: {
        id: true,
        customerCode: true,
        fullName: true,
        email: true,
        phone: true,
        isActive: true,
        createdAt: true,
        orders: {
          where: {
            status: { notIn: ['CANCELLED', 'REFUNDED'] },
            paymentStatus: { not: 'FAILED' },
            ...(query.channel && query.channel !== 'ALL' ? { channel: query.channel } : {}),
          },
          select: {
            id: true,
            channel: true,
            subtotal: true,
            discountTotal: true,
            grandTotal: true,
            createdAt: true,
          },
          orderBy: { createdAt: 'asc' },
        },
      },
    }),
    prisma.refund.findMany({
      where: { status: 'COMPLETED' },
      select: { orderId: true, refundAmount: true },
    }),
  ]);

  const refundByOrder = new Map();
  for (const r of completedRefunds) {
    refundByOrder.set(r.orderId, (refundByOrder.get(r.orderId) || 0) + Number(r.refundAmount || 0));
  }

  const now = new Date();
  const inactivityCutoff = new Date(now.getTime() - INACTIVITY_DAYS * 24 * 60 * 60 * 1000);
  const atRiskCutoff = new Date(now.getTime() - 45 * 24 * 60 * 60 * 1000);
  const newCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let profiles = customers.map((c) => {
    const orders = c.orders || [];
    const totalOrders = orders.length;
    const totalSpending = orders.reduce(
      (sum, o) => sum + Math.max(Number(o.grandTotal || 0) - (refundByOrder.get(o.id) || 0), 0),
      0
    );
    const firstPurchaseDate = totalOrders > 0 ? orders[0].createdAt : null;
    const lastPurchaseDate = totalOrders > 0 ? orders[totalOrders - 1].createdAt : null;
    const primaryChannel = totalOrders > 0 ? orders[0].channel : null;
    const aov = totalOrders > 0 ? Number((totalSpending / totalOrders).toFixed(2)) : 0;

    let segment = 'NEW_CUSTOMERS';
    if (totalOrders === 0) {
      segment = new Date(c.createdAt) >= newCutoff ? 'NEW_CUSTOMERS' : 'INACTIVE';
    } else if (totalSpending >= 5000 || totalOrders >= 5) {
      segment = 'HIGH_VALUE';
    } else if (lastPurchaseDate && new Date(lastPurchaseDate) < inactivityCutoff) {
      segment = 'INACTIVE';
    } else if (lastPurchaseDate && new Date(lastPurchaseDate) < atRiskCutoff) {
      segment = 'AT_RISK';
    } else if (totalOrders >= 3) {
      segment = 'LOYAL_CUSTOMERS';
    } else if (totalOrders === 2) {
      segment = 'REPEAT_BUYERS';
    } else {
      segment = 'ONE_TIME_BUYERS';
    }

    return {
      id: c.id,
      customerCode: c.customerCode,
      fullName: c.fullName,
      email: c.email,
      phone: c.phone,
      isActive: c.isActive,
      createdAt: c.createdAt,
      orders,
      totalOrders,
      totalSpending: Number(totalSpending.toFixed(2)),
      lifetimeValue: Number(totalSpending.toFixed(2)),
      averageOrderValue: aov,
      firstPurchaseDate,
      lastPurchaseDate,
      primaryChannel,
      segment,
    };
  });

  if (query.minLifetimeValue !== undefined && query.minLifetimeValue !== '') {
    profiles = profiles.filter((p) => p.lifetimeValue >= Number(query.minLifetimeValue));
  }
  if (query.maxLifetimeValue !== undefined && query.maxLifetimeValue !== '') {
    profiles = profiles.filter((p) => p.lifetimeValue <= Number(query.maxLifetimeValue));
  }
  if (query.segment && query.segment !== 'ALL') {
    profiles = profiles.filter((p) => p.segment === query.segment);
  }

  return profiles;
};

const getOverview = async (query = {}) => {
  const { start, end, prevStart, prevEnd } = parseDateWindow(query);
  const profiles = await loadCustomerProfiles(query);
  const inactivityCutoff = new Date(end.getTime() - INACTIVITY_DAYS * 24 * 60 * 60 * 1000);

  const calcWindow = (winStart, winEnd) => {
    const newCustomers = profiles.filter((p) => new Date(p.createdAt) >= winStart && new Date(p.createdAt) <= winEnd).length;
    let activeCustomers = 0;
    let returningCustomers = 0;
    let repeatEligible = 0;
    let purchasingCustomers = 0;
    let totalOrders = 0;
    let totalClv = 0;

    for (const p of profiles) {
      const inWin = p.orders.filter((o) => new Date(o.createdAt) >= winStart && new Date(o.createdAt) <= winEnd);
      const beforeWin = p.orders.filter((o) => new Date(o.createdAt) < winStart);
      if (inWin.length > 0) activeCustomers += 1;
      if (inWin.length > 0 && beforeWin.length > 0) returningCustomers += 1;
      if (p.totalOrders > 0) {
        purchasingCustomers += 1;
        totalOrders += p.totalOrders;
        totalClv += p.lifetimeValue;
        if (p.totalOrders > 1) repeatEligible += 1;
      }
    }

    const inactiveCustomers = profiles.filter(
      (p) => !p.lastPurchaseDate || new Date(p.lastPurchaseDate) < inactivityCutoff
    ).length;
    const repeatPurchaseRate = purchasingCustomers > 0 ? Number(((repeatEligible / purchasingCustomers) * 100).toFixed(1)) : 0;
    const averageClv = purchasingCustomers > 0 ? Number((totalClv / purchasingCustomers).toFixed(2)) : 0;
    const averageOrdersPerCustomer = profiles.length > 0 ? Number((totalOrders / profiles.length).toFixed(2)) : 0;

    return {
      totalCustomers: profiles.length,
      newCustomers,
      activeCustomers,
      returningCustomers,
      inactiveCustomers,
      repeatPurchaseRate,
      averageClv,
      averageOrdersPerCustomer,
    };
  };

  const current = calcWindow(start, end);
  const previous = calcWindow(prevStart, prevEnd);

  return {
    period: { startDate: start.toISOString(), endDate: end.toISOString() },
    metrics: current,
    changes: {
      totalCustomers: pctChange(current.totalCustomers, previous.totalCustomers),
      newCustomers: pctChange(current.newCustomers, previous.newCustomers),
      activeCustomers: pctChange(current.activeCustomers, previous.activeCustomers),
      returningCustomers: pctChange(current.returningCustomers, previous.returningCustomers),
      inactiveCustomers: pctChange(current.inactiveCustomers, previous.inactiveCustomers),
      repeatPurchaseRate: pctChange(current.repeatPurchaseRate, previous.repeatPurchaseRate),
      averageClv: pctChange(current.averageClv, previous.averageClv),
      averageOrdersPerCustomer: pctChange(current.averageOrdersPerCustomer, previous.averageOrdersPerCustomer),
    },
    lastUpdatedAt: new Date().toISOString(),
  };
};

const getAcquisition = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const profiles = await loadCustomerProfiles(query);

  const regByDay = new Map();
  const firstPurchaseByDay = new Map();
  let newRegistrations = 0;
  let firstPurchases = 0;
  let daysToFirstSum = 0;
  let daysToFirstCount = 0;
  const channelCounts = { ECOM_WEB: 0, ECOM_APP: 0, POS: 0 };

  for (const p of profiles) {
    const regAt = new Date(p.createdAt);
    if (regAt >= start && regAt <= end) {
      newRegistrations += 1;
      const k = regAt.toISOString().slice(0, 10);
      regByDay.set(k, (regByDay.get(k) || 0) + 1);
    }
    if (p.firstPurchaseDate) {
      const fp = new Date(p.firstPurchaseDate);
      if (fp >= start && fp <= end) {
        firstPurchases += 1;
        const k = fp.toISOString().slice(0, 10);
        firstPurchaseByDay.set(k, (firstPurchaseByDay.get(k) || 0) + 1);
        daysToFirstSum += Math.max((fp.getTime() - regAt.getTime()) / 86400000, 0);
        daysToFirstCount += 1;
        if (p.primaryChannel && channelCounts[p.primaryChannel] !== undefined) {
          channelCounts[p.primaryChannel] += 1;
        }
      }
    }
  }

  const allDays = Array.from(new Set([...regByDay.keys(), ...firstPurchaseByDay.keys()])).sort();
  const series = allDays.map((date) => ({
    date,
    registrations: regByDay.get(date) || 0,
    firstPurchases: firstPurchaseByDay.get(date) || 0,
  }));

  return {
    newRegistrations,
    firstPurchases,
    conversionRate: newRegistrations > 0 ? Number(((firstPurchases / newRegistrations) * 100).toFixed(1)) : 0,
    avgDaysToFirstPurchase: daysToFirstCount > 0 ? Number((daysToFirstSum / daysToFirstCount).toFixed(1)) : 0,
    channelAttribution: Object.entries(channelCounts).map(([channel, count]) => ({ channel, count })),
    series,
  };
};

const getRetention = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const profiles = await loadCustomerProfiles(query);

  let purchasing = 0;
  let repeat = 0;
  let returningInWindow = 0;
  let totalOrders = 0;
  let interOrderDaysSum = 0;
  let interOrderIntervals = 0;

  for (const p of profiles) {
    if (p.totalOrders > 0) {
      purchasing += 1;
      totalOrders += p.totalOrders;
      if (p.totalOrders > 1) repeat += 1;
    }
    const inWin = p.orders.some((o) => new Date(o.createdAt) >= start && new Date(o.createdAt) <= end);
    const beforeWin = p.orders.some((o) => new Date(o.createdAt) < start);
    if (inWin && beforeWin) returningInWindow += 1;

    for (let i = 1; i < p.orders.length; i += 1) {
      const diffDays = (new Date(p.orders[i].createdAt).getTime() - new Date(p.orders[i - 1].createdAt).getTime()) / 86400000;
      interOrderDaysSum += Math.max(diffDays, 0);
      interOrderIntervals += 1;
    }
  }

  return {
    repeatPurchaseRate: purchasing > 0 ? Number(((repeat / purchasing) * 100).toFixed(1)) : 0,
    retentionRate: purchasing > 0 ? Number(((returningInWindow / purchasing) * 100).toFixed(1)) : 0,
    returningCustomers: returningInWindow,
    purchaseFrequency: purchasing > 0 ? Number((totalOrders / purchasing).toFixed(2)) : 0,
    avgDaysBetweenPurchases: interOrderIntervals > 0 ? Number((interOrderDaysSum / interOrderIntervals).toFixed(1)) : 0,
  };
};

const getCohorts = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const now = new Date();
  const cohortMap = new Map();

  for (const p of profiles) {
    if (!p.firstPurchaseDate) continue;
    const fp = new Date(p.firstPurchaseDate);
    const key = `${fp.getFullYear()}-${String(fp.getMonth() + 1).padStart(2, '0')}`;
    const curr = cohortMap.get(key) || { cohortMonth: key, cohortStart: fp, size: 0, m0: 0, m1: 0, m2: 0, m3: 0, m6: 0 };
    curr.size += 1;
    curr.m0 += 1;

    const monthsActive = new Set(
      p.orders.map((o) => {
        const d = new Date(o.createdAt);
        return (d.getFullYear() - fp.getFullYear()) * 12 + (d.getMonth() - fp.getMonth());
      })
    );
    if (monthsActive.has(1)) curr.m1 += 1;
    if (monthsActive.has(2)) curr.m2 += 1;
    if (monthsActive.has(3)) curr.m3 += 1;
    if (monthsActive.has(6)) curr.m6 += 1;
    cohortMap.set(key, curr);
  }

  return Array.from(cohortMap.values())
    .sort((a, b) => b.cohortMonth.localeCompare(a.cohortMonth))
    .slice(0, 12)
    .map((c) => {
      const elapsedMonths = (now.getFullYear() - c.cohortStart.getFullYear()) * 12 + (now.getMonth() - c.cohortStart.getMonth());
      const pct = (val, reqMonths) => (elapsedMonths >= reqMonths && c.size > 0 ? Number(((val / c.size) * 100).toFixed(1)) : null);
      return {
        cohortMonth: c.cohortMonth,
        cohortSize: c.size,
        m0: 100,
        m1: pct(c.m1, 1),
        m2: pct(c.m2, 2),
        m3: pct(c.m3, 3),
        m6: pct(c.m6, 6),
      };
    });
};

const getLifetimeValue = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const buyers = profiles.filter((p) => p.totalOrders > 0);
  const totalRevenue = buyers.reduce((s, p) => s + p.lifetimeValue, 0);
  const totalOrders = buyers.reduce((s, p) => s + p.totalOrders, 0);

  let lifespanSum = 0;
  let lifespanCount = 0;
  for (const b of buyers) {
    if (b.firstPurchaseDate && b.lastPurchaseDate && b.totalOrders > 1) {
      lifespanSum += (new Date(b.lastPurchaseDate).getTime() - new Date(b.firstPurchaseDate).getTime()) / 86400000;
      lifespanCount += 1;
    }
  }

  return {
    averageObservedClv: buyers.length > 0 ? Number((totalRevenue / buyers.length).toFixed(2)) : 0,
    averageOrderValue: totalOrders > 0 ? Number((totalRevenue / totalOrders).toFixed(2)) : 0,
    averagePurchaseFrequency: buyers.length > 0 ? Number((totalOrders / buyers.length).toFixed(2)) : 0,
    averageLifespanDays: lifespanCount > 0 ? Number((lifespanSum / lifespanCount).toFixed(1)) : 0,
    topCustomers: [...buyers].sort((a, b) => b.lifetimeValue - a.lifetimeValue).slice(0, 10),
  };
};

const SEGMENT_LABELS = {
  NEW_CUSTOMERS: 'New Customers',
  ONE_TIME_BUYERS: 'One-Time Buyers',
  REPEAT_BUYERS: 'Repeat Buyers',
  LOYAL_CUSTOMERS: 'Loyal Customers',
  HIGH_VALUE: 'High-Value Customers',
  AT_RISK: 'At-Risk Customers',
  INACTIVE: 'Inactive Customers',
};

const getSegments = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const totalCount = profiles.length;
  const map = new Map(
    Object.keys(SEGMENT_LABELS).map((id) => [
      id,
      { id, name: SEGMENT_LABELS[id], customerCount: 0, revenueContribution: 0, totalOrders: 0 },
    ])
  );

  for (const p of profiles) {
    const seg = map.get(p.segment);
    if (!seg) continue;
    seg.customerCount += 1;
    seg.revenueContribution += p.lifetimeValue;
    seg.totalOrders += p.totalOrders;
  }

  return Array.from(map.values()).map((s) => ({
    id: s.id,
    name: s.name,
    customerCount: s.customerCount,
    percentageOfBase: totalCount > 0 ? Number(((s.customerCount / totalCount) * 100).toFixed(1)) : 0,
    revenueContribution: Number(s.revenueContribution.toFixed(2)),
    averageOrderValue: s.totalOrders > 0 ? Number((s.revenueContribution / s.totalOrders).toFixed(2)) : 0,
  }));
};

const sanitizeCustomerRow = (p, canViewPii) => ({
  id: p.id,
  customerCode: p.customerCode,
  fullName: p.fullName,
  phone: canViewPii ? p.phone : maskPhone(p.phone),
  email: canViewPii ? p.email : maskEmail(p.email),
  createdAt: p.createdAt,
  firstPurchaseDate: p.firstPurchaseDate,
  lastPurchaseDate: p.lastPurchaseDate,
  totalOrders: p.totalOrders,
  totalSpending: p.totalSpending,
  averageOrderValue: p.averageOrderValue,
  lifetimeValue: p.lifetimeValue,
  segment: p.segment,
  primaryChannel: p.primaryChannel,
});

const getSegmentCustomers = async (segmentId, query = {}, canViewPii = true) => {
  const { page, limit, skip } = parsePagination(query);
  const profiles = await loadCustomerProfiles({ ...query, segment: segmentId });
  const total = profiles.length;
  const items = profiles.slice(skip, skip + limit).map((p) => sanitizeCustomerRow(p, canViewPii));
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getTopCustomers = async (query = {}, canViewPii = true) => {
  const { page, limit, skip } = parsePagination(query);
  let profiles = await loadCustomerProfiles(query);

  if (query.search && String(query.search).trim()) {
    const q = String(query.search).trim().toLowerCase();
    profiles = profiles.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        (p.email && p.email.toLowerCase().includes(q)) ||
        p.phone.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }

  const dir = query.sortOrder === 'asc' ? 1 : -1;
  profiles.sort((a, b) => {
    if (query.sortBy === 'totalOrders') return (a.totalOrders - b.totalOrders) * dir;
    if (query.sortBy === 'lastPurchaseDate') {
      return (
        (new Date(a.lastPurchaseDate || 0).getTime() - new Date(b.lastPurchaseDate || 0).getTime()) * dir
      );
    }
    return (a.lifetimeValue - b.lifetimeValue) * dir;
  });

  const total = profiles.length;
  const items = profiles.slice(skip, skip + limit).map((p) => sanitizeCustomerRow(p, canViewPii));
  return { items, meta: buildPaginationMeta({ total, page, limit }) };
};

const getBehavior = async (query = {}) => {
  const { start, end } = parseDateWindow(query);
  const orderWhere = {
    createdAt: { gte: start, lte: end },
    status: { notIn: ['CANCELLED', 'REFUNDED'] },
    paymentStatus: { not: 'FAILED' },
    ...(query.channel && query.channel !== 'ALL' ? { channel: query.channel } : {}),
  };

  const items = await prisma.orderItem.findMany({
    where: { order: orderWhere },
    select: {
      orderId: true,
      quantity: true,
      lineTotal: true,
      productName: true,
      variant: {
        select: {
          product: {
            select: {
              id: true,
              name: true,
              category: { select: { name: true } },
              brand: { select: { name: true } },
            },
          },
        },
      },
    },
  });

  const catMap = new Map();
  const brandMap = new Map();
  const prodMap = new Map();
  const orderIds = new Set();
  let totalUnits = 0;
  let totalRev = 0;

  for (const i of items) {
    orderIds.add(i.orderId);
    const qty = Number(i.quantity || 0);
    const rev = Number(i.lineTotal || 0);
    totalUnits += qty;
    totalRev += rev;

    const cat = i.variant?.product?.category?.name || 'Uncategorized';
    catMap.set(cat, (catMap.get(cat) || 0) + qty);

    const br = i.variant?.product?.brand?.name || 'Hopkid';
    brandMap.set(br, (brandMap.get(br) || 0) + qty);

    const pn = i.variant?.product?.name || i.productName;
    prodMap.set(pn, (prodMap.get(pn) || 0) + qty);
  }

  return {
    averageBasketSize: orderIds.size > 0 ? Number((totalUnits / orderIds.size).toFixed(2)) : 0,
    averageOrderValue: orderIds.size > 0 ? Number((totalRev / orderIds.size).toFixed(2)) : 0,
    topCategories: Array.from(catMap.entries()).map(([name, units]) => ({ name, units })).sort((a, b) => b.units - a.units).slice(0, 8),
    topBrands: Array.from(brandMap.entries()).map(([name, units]) => ({ name, units })).sort((a, b) => b.units - a.units).slice(0, 8),
    topProducts: Array.from(prodMap.entries()).map(([name, units]) => ({ name, units })).sort((a, b) => b.units - a.units).slice(0, 8),
  };
};

const getGeography = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const addresses = await prisma.customerAddress.findMany({
    where: { customerId: { in: profiles.map((p) => p.id) }, isDefault: true },
    select: { customerId: true, city: true, state: true },
  });
  const addrMap = new Map(addresses.map((a) => [a.customerId, a]));

  const geoMap = new Map();
  for (const p of profiles) {
    const addr = addrMap.get(p.id);
    if (!addr) continue;
    const key = `${addr.state}|${addr.city}`;
    const curr = geoMap.get(key) || { state: addr.state, city: addr.city, customerCount: 0, orders: 0, revenue: 0 };
    curr.customerCount += 1;
    curr.orders += p.totalOrders;
    curr.revenue += p.lifetimeValue;
    geoMap.set(key, curr);
  }

  return Array.from(geoMap.values())
    .map((g) => ({
      ...g,
      revenue: Number(g.revenue.toFixed(2)),
      averageOrderValue: g.orders > 0 ? Number((g.revenue / g.orders).toFixed(2)) : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
};

const getChannels = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const channels = ['ECOM_WEB', 'ECOM_APP', 'POS'];
  const map = new Map(
    channels.map((ch) => [ch, { channel: ch, customersAcquired: 0, orders: 0, revenue: 0, repeatCustomers: 0, aov: 0 }])
  );

  for (const p of profiles) {
    if (p.primaryChannel && map.has(p.primaryChannel)) {
      map.get(p.primaryChannel).customersAcquired += 1;
    }
    const chOrders = new Map();
    for (const o of p.orders) {
      const entry = map.get(o.channel);
      if (!entry) continue;
      entry.orders += 1;
      entry.revenue += Number(o.grandTotal || 0);
      chOrders.set(o.channel, (chOrders.get(o.channel) || 0) + 1);
    }
    for (const [ch, cnt] of chOrders.entries()) {
      if (cnt > 1 && map.has(ch)) map.get(ch).repeatCustomers += 1;
    }
  }

  return Array.from(map.values()).map((c) => ({
    ...c,
    revenue: Number(c.revenue.toFixed(2)),
    aov: c.orders > 0 ? Number((c.revenue / c.orders).toFixed(2)) : 0,
  }));
};

const getEngagementAudiences = async (query = {}) => {
  const profiles = await loadCustomerProfiles(query);
  const inactivityCutoff = new Date(Date.now() - INACTIVITY_DAYS * 24 * 60 * 60 * 1000);
  const atRiskCutoff = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);

  return [
    { key: 'NEVER_PURCHASED', label: 'Never Purchased', count: profiles.filter((p) => p.totalOrders === 0).length },
    { key: 'ONE_TIME_BUYERS', label: 'One-Time Buyers', count: profiles.filter((p) => p.totalOrders === 1).length },
    { key: 'AT_RISK', label: 'At-Risk Customers (45d+)', count: profiles.filter((p) => p.lastPurchaseDate && new Date(p.lastPurchaseDate) < atRiskCutoff && new Date(p.lastPurchaseDate) >= inactivityCutoff).length },
    { key: 'INACTIVE', label: 'Inactive Customers (90d+)', count: profiles.filter((p) => !p.lastPurchaseDate || new Date(p.lastPurchaseDate) < inactivityCutoff).length },
    { key: 'HIGH_VALUE', label: 'High-Value Customers', count: profiles.filter((p) => p.segment === 'HIGH_VALUE').length },
  ];
};

const exportCsv = async (query = {}, userId, canViewPii = true) => {
  const { items } = await getTopCustomers({ ...query, page: 1, limit: 5000 }, canViewPii);
  if (userId) {
    await auditLogService.record({
      actorId: userId,
      action: 'EXPORT',
      module: 'Reports',
      description: `Exported ${items.length} customer insights records to CSV`,
      targetEntity: 'Customer',
    });
  }
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const headers = [
    'Customer ID',
    'Customer Name',
    'Phone',
    'Email',
    'Total Orders',
    'Total Spending',
    'AOV',
    'Lifetime Value',
    'Segment',
    'Primary Channel',
  ];
  const rows = items.map((c) => [
    c.id,
    c.fullName,
    c.phone || '',
    c.email || '',
    c.totalOrders,
    c.totalSpending,
    c.averageOrderValue,
    c.lifetimeValue,
    c.segment,
    c.primaryChannel || '',
  ]);
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
};

module.exports = {
  getOverview,
  getAcquisition,
  getRetention,
  getCohorts,
  getLifetimeValue,
  getSegments,
  getSegmentCustomers,
  getTopCustomers,
  getBehavior,
  getGeography,
  getChannels,
  getEngagementAudiences,
  exportCsv,
};
