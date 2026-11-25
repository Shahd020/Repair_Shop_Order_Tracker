
const express = require('express');
const { asyncHandler } = require('../../shared/errors');

const controller = require('../controllers/tracking.controller');

const router = express.Router();

// GET /api/tracking/:code?phone=XXXX
router.get('/:code', asyncHandler(controller.getTracking));

// PATCH /api/tracking/:code/quote
router.patch('/:code/quote', asyncHandler(controller.decideQuote));

// POST /api/tracking/:code/rating
router.post('/:code/rating', asyncHandler(controller.submitRating));

module.exports = router;
