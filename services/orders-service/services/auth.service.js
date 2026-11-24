// Service = business rules + database access for logging in.
const db = require('../../shared/db');
const { checkPassword, signToken, TOKEN_LIFETIME } = require('../../shared/auth');
const { unauthorized } = require('../../shared/errors');

// bcrypt hash of a random value nobody knows. Used when the email doesn't exist, so that
// "unknown email" takes as long as "wrong password" (otherwise timing would reveal which
// emails are registered). It can never match a real password.
const DUMMY_HASH = '$2b$10$.LJ7CCDifXmREn.dPjSNAuopoZgYdqfkSLW2MufCXxba1HET1RU9K';

// Same message for both cases, so the response doesn't reveal whether the email exists.
const BAD_LOGIN = 'Email or password is incorrect.';

async function login(email, password) {
  // technician_id: technicians have a separate id in the technicians table (used by
  // "My jobs"); admins get null.
  const user = await db.queryOne(
    `SELECT u.id, u.name, u.email, u.role, u.password_hash, t.id AS technician_id
       FROM users u
       LEFT JOIN technicians t ON t.user_id = u.id
      WHERE u.email = $1`,
    [email],
  );

  const passwordOk = await checkPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !passwordOk) throw unauthorized(BAD_LOGIN);

  return {
    token: signToken(user),          // JWT with id, role, name — expires after 8 hours
    expiresIn: TOKEN_LIFETIME,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      technicianId: user.technician_id, // null for admin
    },
  };
}

module.exports = { login };
