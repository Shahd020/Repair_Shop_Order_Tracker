// Tests for errors.js — run from the repo root with:  node --test "services/shared/test/*.test.js"
// Uses Node's built-in test runner (no packages to install).
// A "fake res" records what the error handler would send, so no server is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const errors = require('../errors');

function fakeRes() {
  return {
    headersSent: false,
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}
const req = { method: 'POST', path: '/api/orders' };

test('400 with field → { error: { code, message, field } }', () => {
  const res = fakeRes();
  errors.errorHandler(errors.badRequest('Serial number is required.', 'serial_number'), req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.deepEqual(res.body, {
    error: { code: 'VALIDATION_ERROR', message: 'Serial number is required.', field: 'serial_number' },
  });
});

test('error without field has no "field" key', () => {
  const res = fakeRes();
  errors.errorHandler(errors.notFound('Order not found.'), req, res, () => {});
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: { code: 'NOT_FOUND', message: 'Order not found.' } });
});

test('each shortcut uses the right status and code', () => {
  const cases = [
    [errors.invalidTransition('received', 'collected'), 400, 'INVALID_TRANSITION'],
    [errors.unauthorized(), 401, 'UNAUTHORIZED'],
    [errors.forbidden(), 403, 'FORBIDDEN'],
    [errors.conflict('Technician is at full capacity.', 'AT_CAPACITY'), 409, 'AT_CAPACITY'],
    [errors.unsupportedMediaType('Only JPEG or PNG photos.'), 415, 'UNSUPPORTED_MEDIA_TYPE'],
    [errors.tooManyRequests(), 429, 'RATE_LIMITED'],
  ];
  for (const [err, status, code] of cases) {
    const res = fakeRes();
    errors.errorHandler(err, req, res, () => {});
    assert.equal(res.statusCode, status);
    assert.equal(res.body.error.code, code);
  }
});

test('broken JSON body from express.json() → 400 INVALID_JSON', () => {
  const res = fakeRes();
  const parseErr = Object.assign(new SyntaxError('Unexpected token'), { type: 'entity.parse.failed', status: 400 });
  errors.errorHandler(parseErr, req, res, () => {});
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.error.code, 'INVALID_JSON');
});

test('unexpected crash → 500 with generic message, NO stack trace or details leaked', () => {
  const res = fakeRes();
  const originalLog = console.error;
  let logged = '';
  console.error = (line) => { logged = line; }; // capture the server log for this test
  try {
    errors.errorHandler(new Error('connect ECONNREFUSED db.neon.tech password=secret'), req, res, () => {});
  } finally {
    console.error = originalLog;
  }
  assert.equal(res.statusCode, 500);
  assert.deepEqual(res.body, {
    error: { code: 'INTERNAL_ERROR', message: 'Something went wrong on our side. Please try again.' },
  });
  assert.ok(!JSON.stringify(res.body).includes('ECONNREFUSED'), 'internal details must not reach the client');
  assert.ok(logged.includes('ECONNREFUSED'), 'details are kept in the server log');
});

test('asyncHandler passes a rejected promise to next()', async () => {
  let received = null;
  const handler = errors.asyncHandler(async () => { throw errors.notFound('Order not found.'); });
  await handler({}, {}, (err) => { received = err; });
  assert.equal(received.status, 404);
});

test('unknown route → 404 in our format', () => {
  const res = fakeRes();
  errors.notFoundHandler({ method: 'GET', path: '/api/nope' }, res);
  assert.equal(res.statusCode, 404);
  assert.deepEqual(res.body, { error: { code: 'NOT_FOUND', message: 'No route for GET /api/nope.' } });
});
