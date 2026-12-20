const asyncHandler = require('../../../common/utils/asyncHandler');
const apiResponse = require('../../../common/utils/apiResponse');
const movementService = require('../services/stock-movement.service');

const listMovements = asyncHandler(async (req, res) => {
  const { items, meta } = await movementService.listMovements(req.query);
  return apiResponse.success(res, { message: 'Stock movements retrieved', data: items, meta });
});

const getMovement = asyncHandler(async (req, res) => {
  const data = await movementService.getMovementById(req.params.id);
  return apiResponse.success(res, { message: 'Stock movement retrieved', data });
});

const exportMovements = asyncHandler(async (req, res) => {
  const csv = await movementService.exportMovementsCsv(req.query);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="hopkid-stock-movements.csv"');
  return res.status(200).send(csv);
});

module.exports = {
  listMovements,
  getMovement,
  exportMovements,
};
