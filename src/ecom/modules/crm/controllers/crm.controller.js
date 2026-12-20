const { STATUS } = require('../constants/crm.constants');

const getStatus = (_req, res) => {
  return res.status(501).json({
    success: false,
    message: 'CRM module is reserved for future requirements',
    data: { status: STATUS },
    errors: [],
  });
};

module.exports = { getStatus };
