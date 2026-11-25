
const express = require('express');
const { asyncHandler } = require('../../shared/errors');
const { requireAuth } = require('../../shared/auth');
const { requireRole } = require('../../shared/roles');

const controller = require('../controllers/notifications.controller');

const router = express.Router();

// All notification routes require an admin account.
router.use(requireAuth, requireRole('admin'));

// GET /api/notifications?status=
router.get('/', asyncHandler(controller.list));

// POST /api/notifications/:id/attempts
router.post('/:id/attempts', asyncHandler(controller.retry));

module.exports = router;
