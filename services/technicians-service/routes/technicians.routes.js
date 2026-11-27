
const express = require('express');
const { asyncHandler } = require('../../shared/errors');
const { requireJson } = require('../../shared/validate');
const { requireAuth } = require('../../shared/auth');
const { requireRole } = require('../../shared/roles');

const controller = require('../controllers/technicians.controller');
const performanceController = require('../controllers/performance.controller');

const router = express.Router();

router.post(
  '/',
  requireAuth,
  requireRole('admin'),
  requireJson,
  asyncHandler(controller.create)
);

router.get(
  '/',
  requireAuth,
  requireRole('admin'),
  asyncHandler(controller.getAll)
);

// Admin: view performance for all technicians.
router.get(
  '/performance',
  requireAuth,
  requireRole('admin'),
  asyncHandler(performanceController.getAll)
);

// Admin: trigger technician performance recalculation.
router.post(
  '/performance/recalculations',
  requireAuth,
  requireRole('admin'),
  asyncHandler(performanceController.startRecalculation)
);

// Admin or technician: view individual performance.
router.get(
  '/:id/performance',
  requireAuth,
  asyncHandler(performanceController.getOne)
);

// Admin: update technician availability.
router.patch(
  '/:id/availability',
  requireAuth,
  requireRole('admin'),
  requireJson,
  asyncHandler(controller.updateAvailability)
);


// Admin or technician: view technician jobs.
router.get(
  '/:id/jobs',
  requireAuth,
  asyncHandler(controller.getJobs)
);

module.exports = router;


