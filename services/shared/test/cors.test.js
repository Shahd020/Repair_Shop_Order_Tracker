// Tests for cors.js — run from services/shared with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { cors } = require('../cors');

function run(method, origin) {
  const headers = {};
  let status = null;
  let nextCalled = false;
  const res = {
    setHeader: (k, v) => { headers[k] = v; },
    status(code) { status = code; return this; },
    end() {},
  };
  cors()({ method, headers: origin ? { origin } : {} }, res, () => { nextCalled = true; });
  return { headers, status, nextCalled };
}

test.beforeEach(() => { process.env.ALLOWED_ORIGINS = 'http://localhost:5500, https://repair.pages.dev'; });

test('allowed origin gets Access-Control-Allow-Origin and continues', () => {
  const r = run('GET', 'http://localhost:5500');
  assert.equal(r.headers['Access-Control-Allow-Origin'], 'http://localhost:5500');
  assert.equal(r.headers.Vary, 'Origin');
  assert.equal(r.nextCalled, true);
});

test('second origin in the comma list (spaces trimmed) is allowed', () => {
  assert.equal(run('GET', 'https://repair.pages.dev').headers['Access-Control-Allow-Origin'], 'https://repair.pages.dev');
});

test('unknown origin gets NO CORS header (browser will block it)', () => {
  const r = run('GET', 'https://evil.example');
  assert.equal(r.headers['Access-Control-Allow-Origin'], undefined);
  assert.equal(r.nextCalled, true);
});

test('preflight OPTIONS answers 200 with methods and headers, does not reach the routes', () => {
  const r = run('OPTIONS', 'http://localhost:5500');
  assert.equal(r.status, 200);
  assert.match(r.headers['Access-Control-Allow-Headers'], /Authorization/);
  assert.match(r.headers['Access-Control-Allow-Methods'], /PATCH/);
  assert.equal(r.nextCalled, false);
});

test('Postman/curl (no Origin header) still works', () => {
  assert.equal(run('POST', undefined).nextCalled, true);
});
