const store = new Map();
let catalogVersion = Date.now();

const getCatalogVersion = () => catalogVersion;

const invalidateCatalogCache = () => {
  catalogVersion += 1;
  store.clear();
  return catalogVersion;
};

const getOrSetCatalogCache = async (key, ttlMs, loader) => {
  const versionedKey = `v${catalogVersion}:${key}`;
  const entry = store.get(versionedKey);
  if (entry && entry.expiresAt > Date.now()) {
    return entry.value;
  }
  const value = await loader();
  store.set(versionedKey, {
    value,
    expiresAt: Date.now() + ttlMs,
  });
  return value;
};

const invalidateCatalogOnWrite = (req, res, next) => {
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    res.on('finish', () => {
      if (res.statusCode < 400) {
        invalidateCatalogCache();
      }
    });
  }
  next();
};

module.exports = {
  getCatalogVersion,
  invalidateCatalogCache,
  getOrSetCatalogCache,
  invalidateCatalogOnWrite,
};
