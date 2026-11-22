// =====================================================================
// Authentication helpers — shared by every service (Team 02)
//
// Staff (admin / technician) log in once and receive a JWT. The browser sends it
// on every request:   Authorization: Bearer <token>
// requireAuth checks it and puts the user on req.user = { id, role, name }.
//
//   const { requireAuth } = require('../../shared/auth');
//   const { requireRole } = require('../../shared/roles');
//   router.post('/', requireAuth, requireRole('admin'), requireJson, asyncHandler(controller.create));
//
// The login ROUTE itself lives in orders-service (it needs the users table).
// =====================================================================
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { unauthorized } = require('./errors');

const ALGORITHM = 'HS256';      // the only algorithm we sign with AND accept
const TOKEN_LIFETIME = '8h';    // about one shift; then the user logs in again
const BCRYPT_ROUNDS = 10;       // cost factor: higher = slower to guess passwords

/**
 * The secret is read on first use (not at load time) so the Secrets Manager loader
 * can set JWT_SECRET at Lambda start-up. A short secret is refused — it could be guessed.
 * (Plain Error → logged on the server, client sees a generic 500. The secret is never logged.)
 */
function getSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('JWT_SECRET is missing or shorter than 32 characters.');
  }
  return secret;
}

/** Create a token for a logged-in user. user = { id, role, name } from the users table. */
function signToken(user) {
  return jwt.sign(
    { sub: String(user.id), role: user.role, name: user.name }, // "sub" (subject) = standard name for the user id
    getSecret(),
    { algorithm: ALGORITHM, expiresIn: TOKEN_LIFETIME },
  );
}

/**
 * Check a token: correct signature, not expired, HS256 only.
 * Pinning the algorithm blocks the known attack where a forged token says "alg: none".
 * Returns { id, role, name } or throws a 401 AppError.
 */
function verifyToken(token) {
  try {
    const payload = jwt.verify(token, getSecret(), { algorithms: [ALGORITHM] });
    return { id: Number(payload.sub), role: payload.role, name: payload.name };
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw unauthorized('Your session has expired. Please log in again.');
    if (err.name === 'JsonWebTokenError' || err.name === 'NotBeforeError') {
      throw unauthorized('Your login is not valid. Please log in again.');
    }
    throw err; // e.g. missing JWT_SECRET → real server problem → 500
  }
}

/** Middleware: only logged-in staff get past this. Sets req.user. */
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(unauthorized('Please log in to continue.'));
  }
  try {
    req.user = verifyToken(token);
    return next();
  } catch (err) {
    return next(err);
  }
}

/** Hash a password before saving it (never store the plain password). */
function hashPassword(plain) {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

/** Compare a typed password with the saved hash → true/false. */
function checkPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

module.exports = { signToken, verifyToken, requireAuth, hashPassword, checkPassword, TOKEN_LIFETIME };
