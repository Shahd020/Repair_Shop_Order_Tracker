// =====================================================================
// Shared input validation — used by every controller (Team 02)
//
// Module rule 4: validate EVERY request on the server; bad input = 400 with a
// clear message, never a crash. Each function either RETURNS a clean value
// (trimmed string, real number...) or THROWS badRequest(message, field), which
// errorHandler turns into:
//   400 { "error": { "code": "VALIDATION_ERROR", "message": "...", "field": "deviceModel" } }
//
// Example (in a controller):
//   const v = require('../../shared/validate');
//   v.allowOnly(req.body, ['customerId', 'deviceType', 'priority']);
//   const deviceType = v.string(req.body, 'deviceType', { label: 'Device type', max: 50 });
//   const priority   = v.oneOf(req.body, 'priority', ['Low', 'Medium', 'High']);
//   const estimate   = v.money(req.body, 'initialEstimate', { label: 'Initial estimate' });
//
// Options shared by all checks:
//   label    – the name used in the message (defaults to the field name)
//   required – default true; when false, a missing value returns undefined
// =====================================================================
const { badRequest, unsupportedMediaType } = require('./errors');

const isMissing = (value) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '');

/** Shared start of every check: handles missing values. Returns true if the caller should stop. */
function missing(source, field, { label = field, required = true } = {}) {
  if (!isMissing(source && source[field])) return false;
  if (required) throw badRequest(`${label} is required.`, field);
  return true;
}

/** Text. Trims spaces. min/max = length limits. pattern = optional RegExp with patternMessage. */
function string(source, field, options = {}) {
  const { label = field, min = 1, max = 255, pattern, patternMessage } = options;
  if (missing(source, field, options)) return undefined;
  const value = source[field];
  if (typeof value !== 'string') throw badRequest(`${label} must be text.`, field);
  const text = value.trim();
  if (text.length < min) throw badRequest(`${label} must be at least ${min} characters.`, field);
  if (text.length > max) throw badRequest(`${label} must be at most ${max} characters.`, field);
  if (pattern && !pattern.test(text)) throw badRequest(patternMessage || `${label} has an invalid format.`, field);
  return text;
}

/** Whole number (accepts 5 or "5"). min/max inclusive. */
function integer(source, field, options = {}) {
  const { label = field, min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = options;
  if (missing(source, field, options)) return undefined;
  const raw = source[field];
  const value = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) throw badRequest(`${label} must be a whole number.`, field);
  if (value < min || value > max) throw badRequest(`${label} must be between ${min} and ${max}.`, field);
  return value;
}

/** Decimal number (accepts 2.5 or "2.5"). decimals = max digits after the point. */
function number(source, field, options = {}) {
  const { label = field, min = -Infinity, max = Infinity, decimals } = options;
  if (missing(source, field, options)) return undefined;
  const raw = source[field];
  const value = typeof raw === 'string' ? Number(raw.trim()) : raw;
  if (typeof value !== 'number' || !Number.isFinite(value)) throw badRequest(`${label} must be a number.`, field);
  if (value < min) throw badRequest(`${label} must be ${min} or more.`, field);
  if (value > max) throw badRequest(`${label} must be ${max} or less.`, field);
  if (decimals !== undefined && Math.round(value * 10 ** decimals) / 10 ** decimals !== value) {
    throw badRequest(`${label} can have at most ${decimals} decimal places.`, field);
  }
  return value;
}

/** Money in EGP: 0 or more, at most 2 decimals. */
function money(source, field, options = {}) {
  return number(source, field, { min: 0, max: 1000000, decimals: 2, ...options });
}

/** true/false only (also accepts the strings "true"/"false", e.g. from query strings). */
function boolean(source, field, options = {}) {
  const { label = field } = options;
  if (missing(source, field, options)) return undefined;
  const value = source[field];
  if (value === true || value === 'true') return true;
  if (value === false || value === 'false') return false;
  throw badRequest(`${label} must be true or false.`, field);
}

/** One of a fixed list, e.g. ['Low', 'Medium', 'High']. Exact match (case-sensitive). */
function oneOf(source, field, allowed, options = {}) {
  const { label = field } = options;
  if (missing(source, field, options)) return undefined;
  const value = source[field];
  if (!allowed.includes(value)) throw badRequest(`${label} must be one of: ${allowed.join(', ')}.`, field);
  return value;
}

/** Email address, lower-cased. A simple practical check (something@something.tld). */
function email(source, field, options = {}) {
  const text = string(source, field, { max: 254, ...options });
  if (text === undefined) return undefined;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text)) {
    throw badRequest(`${options.label || field} must be a valid email address, e.g. name@example.com.`, field);
  }
  return text.toLowerCase();
}

/** Egyptian mobile number: 11 digits starting 010, 011, 012 or 015 (spaces/dashes removed). */
function egyptianPhone(source, field, options = {}) {
  const { label = field } = options;
  if (missing(source, field, options)) return undefined;
  if (typeof source[field] !== 'string') throw badRequest(`${label} must be text.`, field);
  const digits = source[field].replace(/[\s-]/g, '');
  if (!/^01[0125]\d{8}$/.test(digits)) {
    throw badRequest(`${label} must be an Egyptian mobile number, e.g. 01012345678.`, field);
  }
  return digits;
}

/** Database id from the URL or body: a positive whole number. */
function id(source, field, options = {}) {
  return integer(source, field, { min: 1, max: 2147483647, ...options });
}

/**
 * Reject fields we don't expect — so nobody can sneak in e.g. { status: "collected" }
 * or { role: "admin" } and have it saved by accident.
 */
function allowOnly(source, allowedFields) {
  for (const key of Object.keys(source || {})) {
    if (!allowedFields.includes(key)) throw badRequest(`Unknown field "${key}".`, key);
  }
}

/**
 * Middleware for POST/PUT/PATCH routes: the body must be a JSON object.
 *   router.post('/', requireJson, asyncHandler(controller.create));
 * Wrong Content-Type → 415. JSON that is an array/number/string → 400.
 */
function requireJson(req, res, next) {
  const type = (req.headers['content-type'] || '').toLowerCase();
  if (!type.startsWith('application/json')) {
    return next(unsupportedMediaType('Send the request body as JSON (Content-Type: application/json).'));
  }
  if (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body)) {
    return next(badRequest('The request body must be a JSON object.'));
  }
  return next();
}

module.exports = { string, integer, number, money, boolean, oneOf, email, egyptianPhone, id, allowOnly, requireJson };
