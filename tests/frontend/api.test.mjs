// Tests for frontend/js/config.js + api.js — run from the repo root with:
//   node --test        (no path: finds every *.test.js / *.test.mjs in the repo, skips node_modules)
// (Frontend tests live outside frontend/ so they are not published to Cloudflare Pages.)
// The browser objects (window, sessionStorage, fetch) are replaced with small fakes.
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- fake browser ----
const store = new Map();
globalThis.sessionStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const visited = [];
globalThis.window = { location: { hostname: 'localhost', assign: (url) => visited.push(url) } };

let lastCall = null;
let nextResponse = null; // { status, body } or an Error to throw
globalThis.fetch = async (url, init) => {
  lastCall = { url, init };
  if (nextResponse instanceof Error) throw nextResponse;
  const { status, body = '' } = nextResponse;
  return { ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) };
};

// Import AFTER the fakes exist (config.js reads window.location when it loads).
const { apiUrl } = await import('../../frontend/js/config.js');
const { api, ApiError, saveSession, getUser, getToken } = await import('../../frontend/js/api.js');

test('config: local paths go to the right service port', () => {
  assert.equal(apiUrl('/api/auth/login'), 'http://localhost:3001/api/auth/login');
  assert.equal(apiUrl('/api/orders?status=received'), 'http://localhost:3001/api/orders?status=received');
  assert.equal(apiUrl('/api/tracking/RS-7K4Q9P'), 'http://localhost:3002/api/tracking/RS-7K4Q9P');
  assert.equal(apiUrl('/api/assignments/suggestion?orderId=4'), 'http://localhost:3003/api/assignments/suggestion?orderId=4');
  assert.throws(() => apiUrl('/api/ordersX'), /no local service/);
});

test('success: sends JSON + token, returns parsed body', async () => {
  saveSession('abc.def.ghi', { id: 1, name: 'Shahd M.', role: 'admin' });
  nextResponse = { status: 201, body: { id: 9, trackingCode: 'RS-7K4Q9P' } };
  const data = await api.post('/api/orders', { deviceType: 'Phone' });
  assert.deepEqual(data, { id: 9, trackingCode: 'RS-7K4Q9P' });
  assert.equal(lastCall.init.method, 'POST');
  assert.equal(lastCall.init.headers.Authorization, 'Bearer abc.def.ghi');
  assert.equal(lastCall.init.headers['Content-Type'], 'application/json');
  assert.equal(lastCall.init.body, '{"deviceType":"Phone"}');
  assert.equal(getUser().role, 'admin');
});

test('GET has no body and no Content-Type', async () => {
  nextResponse = { status: 200, body: [] };
  await api.get('/api/orders');
  assert.equal(lastCall.init.body, undefined);
  assert.equal(lastCall.init.headers['Content-Type'], undefined);
});

test('400 with field → ApiError that showApiError understands', async () => {
  nextResponse = { status: 400, body: { error: { code: 'VALIDATION_ERROR', message: 'Serial number is required.', field: 'serialNumber' } } };
  await assert.rejects(api.post('/api/orders', {}), (err) => {
    assert.ok(err instanceof ApiError);
    assert.deepEqual([err.status, err.code, err.message, err.field], [400, 'VALIDATION_ERROR', 'Serial number is required.', 'serialNumber']);
    return true;
  });
});

test('non-JSON error page (e.g. gateway HTML) → generic message, no crash', async () => {
  nextResponse = { status: 502, body: '<html>Bad Gateway</html>' };
  await assert.rejects(api.get('/api/orders'), (err) => err.status === 502 && err.code === 'INTERNAL_ERROR');
});

test('network failure → status 0 NETWORK_ERROR', async () => {
  nextResponse = new TypeError('Failed to fetch');
  await assert.rejects(api.get('/api/orders'), (err) => err.status === 0 && err.code === 'NETWORK_ERROR');
});

test('401 when a token was sent → session cleared, redirect to login', async () => {
  saveSession('expired.token.x', { id: 1, role: 'admin' });
  nextResponse = { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Your session has expired. Please log in again.' } } };
  await assert.rejects(api.get('/api/orders'), (err) => err.status === 401);
  assert.equal(getToken(), null);
  assert.equal(visited.at(-1), '/index.html?expired=1');
});

test('401 on login (no token sent) → no redirect, just the error', async () => {
  visited.length = 0;
  nextResponse = { status: 401, body: { error: { code: 'UNAUTHORIZED', message: 'Email or password is incorrect.' } } };
  await assert.rejects(api.post('/api/auth/login', { email: 'a@b.co', password: 'x' }, { auth: false }),
    (err) => err.message === 'Email or password is incorrect.');
  assert.equal(visited.length, 0);
});

test('204 No Content → null', async () => {
  nextResponse = { status: 204, body: '' };
  assert.equal(await api.delete('/api/orders/1/photos/2'), null);
});
