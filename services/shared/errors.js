// =====================================================================
// Shared error handling — used by every service (Team 02)
//
// Every error the API sends has ONE shape (module rule 3):
//   { "error": { "code": "VALIDATION_ERROR", "message": "...", "field": "serial_number" } }
// "field" is optional — only on 400s about one input, so the frontend can show the
// message next to that input (team decision). Stack traces are never sent to the client.
//
// How to use in a service:
//   const { badRequest, notFound, asyncHandler, notFoundHandler, errorHandler } = require('../shared/errors');
//   throw badRequest('Serial number is required.', 'serial_number');   // anywhere in a request
//   app.use(notFoundHandler); app.use(errorHandler);                    // LAST lines of app.js
// =====================================================================

// Error codes shared by all services. Services may add their own specific 409 codes
// (e.g. AT_CAPACITY, NO_TECHNICIAN_AVAILABLE) — write them in UPPER_SNAKE_CASE.
const CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',           // 400 bad input
  INVALID_JSON: 'INVALID_JSON',                   // 400 body is not valid JSON
  INVALID_TRANSITION: 'INVALID_TRANSITION',       // 400 status move not allowed (statusRules.js)
  UNAUTHORIZED: 'UNAUTHORIZED',                   // 401 not logged in / bad or expired token
  FORBIDDEN: 'FORBIDDEN',                         // 403 logged in, but wrong role / not your data
  NOT_FOUND: 'NOT_FOUND',                         // 404
  CONFLICT: 'CONFLICT',                           // 409 generic conflict
  UNSUPPORTED_MEDIA_TYPE: 'UNSUPPORTED_MEDIA_TYPE', // 415 wrong Content-Type / file type
  RATE_LIMITED: 'RATE_LIMITED',                   // 429
  INTERNAL_ERROR: 'INTERNAL_ERROR',               // 500
};

/**
 * An error we EXPECT and want to send to the client as-is.
 * Anything that is not an AppError is treated as a bug → 500 with a generic message.
 */
class AppError extends Error {
  constructor(status, code, message, field) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    if (field) this.field = field;
  }
}

// ---------- Shortcuts: one per status code we use ----------
const badRequest = (message, field) => new AppError(400, CODES.VALIDATION_ERROR, message, field);
const invalidTransition = (from, to) =>
  new AppError(400, CODES.INVALID_TRANSITION, `An order can't move from "${from}" to "${to}".`);
const unauthorized = (message = 'Please log in to continue.') => new AppError(401, CODES.UNAUTHORIZED, message);
const forbidden = (message = "You don't have permission to do this.") => new AppError(403, CODES.FORBIDDEN, message);
const notFound = (message = 'Not found.') => new AppError(404, CODES.NOT_FOUND, message);
const conflict = (message, code = CODES.CONFLICT) => new AppError(409, code, message);
const unsupportedMediaType = (message) => new AppError(415, CODES.UNSUPPORTED_MEDIA_TYPE, message);
const tooManyRequests = (message = 'Too many attempts. Please wait a minute and try again.') =>
  new AppError(429, CODES.RATE_LIMITED, message);

/** Build the JSON body. Used by the error handler (and by workers that need the same shape). */
function errorBody(code, message, field) {
  const error = { code, message };
  if (field) error.field = field;
  return { error };
}

/**
 * Express 4 does NOT catch errors thrown inside async functions — the request would hang.
 * Wrap every async controller:  router.post('/', asyncHandler(controller.create));
 * Any rejected promise is passed to next(err) → errorHandler.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Unknown route → 404 in our format (instead of Express's default HTML page). */
function notFoundHandler(req, res) {
  res.status(404).json(errorBody(CODES.NOT_FOUND, `No route for ${req.method} ${req.path}.`));
}

/**
 * The ONE place an error becomes a response. Express knows it is an error handler
 * because it has 4 parameters (err, req, res, next) — keep all four.
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err); // response already started: let Express close it

  // 1. Our own expected errors.
  if (err instanceof AppError) {
    return res.status(err.status).json(errorBody(err.code, err.message, err.field));
  }

  // 2. Errors from express.json() (the body parser) — the client sent a bad body.
  switch (err.type) {
    case 'entity.parse.failed':
      return res.status(400).json(errorBody(CODES.INVALID_JSON, 'The request body is not valid JSON.'));
    case 'entity.too.large': // 413 is not in our allowed status list → 400 with a clear message
      return res.status(400).json(errorBody(CODES.VALIDATION_ERROR, 'The request body is too large.'));
    case 'encoding.unsupported':
    case 'charset.unsupported':
      return res.status(415).json(errorBody(CODES.UNSUPPORTED_MEDIA_TYPE, 'Send the body as UTF-8 JSON.'));
    default:
      break;
  }

  // 3. Anything else is a bug or an outage (DB down, typo...). Log details on the SERVER
  //    (→ CloudWatch Logs on Lambda) but send the client only a generic message.
  console.error(JSON.stringify({
    level: 'error',
    method: req.method,
    path: req.path,
    name: err.name,
    message: err.message,
    stack: err.stack,
  }));
  return res.status(500).json(errorBody(CODES.INTERNAL_ERROR, 'Something went wrong on our side. Please try again.'));
}

module.exports = {
  CODES,
  AppError,
  badRequest,
  invalidTransition,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  unsupportedMediaType,
  tooManyRequests,
  errorBody,
  asyncHandler,
  notFoundHandler,
  errorHandler,
};
