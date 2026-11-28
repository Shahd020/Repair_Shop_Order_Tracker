// Controller = check the input, call the service, choose the response.
const v = require('../../shared/validate');
const authService = require('../services/auth.service');

// POST /api/auth/login   body: { "email": "...", "password": "..." }
async function login(req, res) {
  v.allowOnly(req.body, ['email', 'password']);
  const email = v.email(req.body, 'email', { label: 'Email' }); // trimmed + lower-cased
  // Checked for presence/type/length only - the password itself is used EXACTLY as typed
  // (never trimmed: spaces can be part of a password).
  v.string(req.body, 'password', { label: 'Password', max: 128 });

  const result = await authService.login(email, req.body.password);
  res.status(200).json(result);
}

module.exports = { login };
