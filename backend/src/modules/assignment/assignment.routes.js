'use strict';

const { Router } = require('express');
const Joi = require('joi');
const auth = require('../../core/middleware/authMiddleware');
const rbac = require('../../core/middleware/rbac');
const validate = require('../../core/middleware/validate');
const auditLog = require('../../core/middleware/auditLog');
const { defaultLimiter } = require('../../core/middleware/rateLimiter');
const asyncHandler = require('../../core/utils/asyncHandler');
const api = require('../../core/utils/apiResponse');
const service = require('./assignment.service');

const objectId = Joi.string().hex().length(24);
const prescription = Joi.object({
  patientId: objectId.required(),
  exercises: Joi.array().items(Joi.object({
    name: Joi.string().trim().min(1).max(120).required(),
    sets: Joi.number().integer().min(1).max(20),
    reps: Joi.number().integer().min(1).max(100),
    instructions: Joi.string().trim().max(1000).allow(''),
  })).min(1).max(30).required(),
  schedule: Joi.object({
    startDate: Joi.date().iso().required(),
    duration: Joi.string().valid('1 week', '2 weeks', '3 weeks', '4 weeks').required(),
    frequency: Joi.string().valid('Daily', 'Every other day', 'Weekly').required(),
    timeOfDay: Joi.string().valid('Morning', 'Afternoon', 'Evening').required(),
  }).required(),
}).required();

const filters = Joi.object({
  patientId: objectId,
  cursor: Joi.string().max(64),
  limit: Joi.number().integer().min(1).max(100),
});

/**
 * @openapi
 * /api/v1/assignments:
 *   get:
 *     summary: List my assigned exercise plans
 *     responses:
 *       200:
 *         description: Paginated exercise plans
 *   post:
 *     summary: Assign a scheduled plan to a current patient
 *     responses:
 *       201:
 *         description: Newly saved plan
 * /api/v1/assignments/{id}/complete:
 *   patch:
 *     summary: Mark my plan as completed
 *     parameters:
 *       - name: id
 *         in: path
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Plan with its original completion time
 */
const router = Router();
router.use(auth, defaultLimiter);
router.get('/', rbac('patient', 'therapist'), validate(filters, { source: 'query' }),
  asyncHandler(async (req, res) => {
    const { data, pagination } = await service.list(req.user, req.query);
    return api.paginated(res, data, pagination);
  })
);
router.post('/', rbac('therapist'), validate(prescription), auditLog('ASSIGN', 'assignment'),
  asyncHandler(async (req, res) => {
    return api.success(res, await service.assign(req.user.mongoId, req.body), 201);
  })
);
router.patch('/:id/complete', rbac('patient'),
  validate(Joi.object({ id: objectId.required() }), { source: 'params' }),
  auditLog('COMPLETE', 'assignment'),
  asyncHandler(async (req, res) => {
    return api.success(res, await service.complete(req.user.mongoId, req.params.id));
  })
);

module.exports = router;
