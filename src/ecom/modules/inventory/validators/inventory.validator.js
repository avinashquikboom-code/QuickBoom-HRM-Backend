const Joi = require('joi');
const { ADJUSTMENT_TYPES } = require('../constants/inventory.constants');

const createWarehouseSchema = Joi.object({
  code: Joi.string().min(2).max(40).required(),
  name: Joi.string().min(2).max(120).required(),
  type: Joi.string().valid('WAREHOUSE', 'STORE').default('WAREHOUSE'),
  address: Joi.string().allow('', null).optional(),
  city: Joi.string().allow('', null).optional(),
  state: Joi.string().allow('', null).optional(),
  phone: Joi.string().allow('', null).optional(),
  managerName: Joi.string().allow('', null).optional(),
  isActive: Joi.boolean().optional(),
});

const updateWarehouseSchema = Joi.object({
  code: Joi.string().min(2).max(40).optional(),
  name: Joi.string().min(2).max(120).optional(),
  type: Joi.string().valid('WAREHOUSE', 'STORE').optional(),
  address: Joi.string().allow('', null).optional(),
  city: Joi.string().allow('', null).optional(),
  state: Joi.string().allow('', null).optional(),
  phone: Joi.string().allow('', null).optional(),
  managerName: Joi.string().allow('', null).optional(),
  isActive: Joi.boolean().optional(),
});

const warehouseStatusSchema = Joi.object({
  isActive: Joi.boolean().required(),
});

const stockMutationSchema = Joi.object({
  warehouseId: Joi.string().uuid().required(),
  variantId: Joi.string().uuid().required(),
  quantity: Joi.number().integer().min(1).required(),
  note: Joi.string().max(255).optional(),
  referenceType: Joi.string().max(60).optional(),
  referenceId: Joi.string().max(120).optional(),
});

const stockAdjustmentSchema = Joi.object({
  warehouseId: Joi.string().uuid().required(),
  variantId: Joi.string().uuid().required(),
  newQuantity: Joi.number().integer().min(0).optional(),
  adjustmentType: Joi.string()
    .valid(...Object.values(ADJUSTMENT_TYPES))
    .optional(),
  quantity: Joi.number().integer().min(0).optional(),
  reason: Joi.string().trim().min(2).max(255).optional(),
  referenceNumber: Joi.string().trim().max(120).allow('', null).optional(),
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  note: Joi.string().trim().max(500).allow('', null).optional(),
  allowNegative: Joi.boolean().optional(),
});

const adminAdjustmentSchema = Joi.object({
  warehouseId: Joi.string().uuid().required(),
  variantId: Joi.string().uuid().required(),
  adjustmentType: Joi.string()
    .valid(...Object.values(ADJUSTMENT_TYPES))
    .required(),
  quantity: Joi.number().integer().min(0).required(),
  reason: Joi.string().trim().min(2).max(255).required(),
  referenceNumber: Joi.string().trim().max(120).allow('', null).optional(),
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  allowNegative: Joi.boolean().default(false),
});

const thresholdSchema = Joi.object({
  lowStockThreshold: Joi.number().integer().min(0).max(100000).required(),
  reorderQuantity: Joi.number().integer().min(0).max(100000).optional(),
});

const stockTransferSchema = Joi.object({
  fromWarehouseId: Joi.string().uuid().required(),
  toWarehouseId: Joi.string().uuid().required(),
  variantId: Joi.string().uuid().required(),
  quantity: Joi.number().integer().min(1).required(),
  note: Joi.string().max(255).optional(),
});

const createTransferSchema = Joi.object({
  sourceWarehouseId: Joi.string().uuid().required(),
  destinationWarehouseId: Joi.string().uuid().required(),
  reference: Joi.string().trim().max(120).allow('', null).optional(),
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  submitImmediately: Joi.boolean().default(false),
  items: Joi.array()
    .items(
      Joi.object({
        variantId: Joi.string().uuid().required(),
        quantity: Joi.number().integer().min(1).required(),
      })
    )
    .min(1)
    .required(),
});

const receiveTransferSchema = Joi.object({
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  items: Joi.array()
    .items(
      Joi.object({
        itemId: Joi.string().uuid().optional(),
        variantId: Joi.string().uuid().required(),
        receivedQuantity: Joi.number().integer().min(0).required(),
      })
    )
    .optional(),
});

const createReceiptSchema = Joi.object({
  warehouseId: Joi.string().uuid().required(),
  purchaseReference: Joi.string().trim().max(120).allow('', null).optional(),
  supplierReference: Joi.string().trim().max(120).allow('', null).optional(),
  notes: Joi.string().trim().max(500).allow('', null).optional(),
  items: Joi.array()
    .items(
      Joi.object({
        variantId: Joi.string().uuid().required(),
        receivedQuantity: Joi.number().integer().min(1).required(),
        damagedQuantity: Joi.number().integer().min(0).default(0),
        acceptedQuantity: Joi.number().integer().min(0).optional(),
        notes: Joi.string().trim().max(255).allow('', null).optional(),
      })
    )
    .min(1)
    .required(),
});

module.exports = {
  createWarehouseSchema,
  updateWarehouseSchema,
  warehouseStatusSchema,
  stockMutationSchema,
  stockAdjustmentSchema,
  adminAdjustmentSchema,
  thresholdSchema,
  stockTransferSchema,
  createTransferSchema,
  receiveTransferSchema,
  createReceiptSchema,
};
