const parsePagination = (query = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 20, 1), 100);
  const skip = (page - 1) * limit;
  const cursor = query.cursor ? String(query.cursor) : null;
  const sortBy = query.sortBy ? String(query.sortBy) : 'createdAt';
  const sortOrder = String(query.sortOrder || 'desc').toLowerCase() === 'asc' ? 'asc' : 'desc';

  return { page, limit, skip, cursor, sortBy, sortOrder };
};

const buildPaginationMeta = ({ total, page, limit, nextCursor = null }) => ({
  total,
  page,
  limit,
  totalPages: Math.max(Math.ceil(total / limit), 1),
  ...(nextCursor ? { nextCursor } : {}),
});

module.exports = {
  parsePagination,
  buildPaginationMeta,
};
