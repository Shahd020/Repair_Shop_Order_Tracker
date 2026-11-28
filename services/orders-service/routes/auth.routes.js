// Routes = which URL + method goes to which controller, and which middleware runs first.
const express = require('express');
const { asyncHandler } = require('../../shared/errors');
const { requireJson } = require('../../shared/validate');
const controller = require('../controllers/auth.controller');

const router = express.Router();

// POST /api/auth/login - public (this is how you GET a token)
router.post('/login', requireJson, asyncHandler(controller.login));

module.exports = router;
