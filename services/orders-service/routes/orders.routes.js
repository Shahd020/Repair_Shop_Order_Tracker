// /api/orders routes. Order of middleware matters:
//   requireAuth (401) → requireRole (403) → requireJson (415) → controller (400 / 201 ...)
const express = require('express');
const { asyncHandler } = require('../../shared/errors');
const { requireJson } = require('../../shared/validate');
const { requireAuth } = require('../../shared/auth');
const { requireRole } = require('../../shared/roles');
const controller = require('../controllers/orders.controller');

const router = express.Router();

// GET /api/orders?status=&priority=&overdue=&search= — list (admin and technicians)
router.get('/', requireAuth, requireRole('admin', 'technician'), asyncHandler(controller.list));

// POST /api/orders — register a new repair order (admin only)
router.post('/', requireAuth, requireRole('admin'), requireJson, asyncHandler(controller.create));

module.exports = router;
