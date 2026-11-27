
const express = require('express');
const { asyncHandler } = require('../../shared/errors');
const { requireAuth } = require('../../shared/auth');
const { requireRole } = require('../../shared/roles');
const { requireJson } = require('../../shared/validate');
const controller = require('../controllers/assignments.controller');

const router = express.Router();

// GET /api/assignments/suggestion?orderId=123 (admin only, like the assignment itself)
router.get(
  '/suggestion',
  requireAuth,
  requireRole('admin'),
  asyncHandler(controller.getSuggestion)
);

// PUT /api/assignments/:orderId
router.put(
  '/:orderId',
  requireAuth,
  requireRole('admin'),
  requireJson,
  asyncHandler(controller.assign)
);


module.exports = router;
