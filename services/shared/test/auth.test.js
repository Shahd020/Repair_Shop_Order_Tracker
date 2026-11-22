// Tests for auth.js and roles.js — run from services/shared with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = 'test-secret-only-for-unit-tests-0123456789'; // 40+ chars, test value
const auth = require('../auth');
const { requireRole } = require('../roles');

const mona = { id: 7, role: 'technician', name: 'Mona Adel' };

/** Run a middleware and return what it passed to next() (undefined = success). */
function run(middleware, req) {
  let result = 'next not called';
  middleware(req, {}, (err) => { result = err; });
  return result;
}
const withToken = (token) => ({ headers: { authorization: `Bearer ${token}` } });

test('signToken → verifyToken round trip', () => {
  const token = auth.signToken(mona);
  assert.deepEqual(auth.verifyToken(token), { id: 7, role: 'technician', name: 'Mona Adel' });
});

test('requireAuth: valid token sets req.user', () => {
  const req = withToken(auth.signToken(mona));
  assert.equal(run(auth.requireAuth, req), undefined);
  assert.equal(req.user.id, 7);
});

test('requireAuth: missing or malformed header → 401', () => {
  assert.equal(run(auth.requireAuth, { headers: {} }).status, 401);
  assert.equal(run(auth.requireAuth, { headers: { authorization: 'Token abc' } }).status, 401);
  assert.equal(run(auth.requireAuth, { headers: { authorization: 'Bearer' } }).status, 401);
});

test('requireAuth: tampered token → 401', () => {
  const token = auth.signToken(mona);
  const [h, , s] = token.split('.');
  const fakeBody = Buffer.from(JSON.stringify({ sub: '7', role: 'admin', name: 'Mona Adel' })).toString('base64url');
  const err = run(auth.requireAuth, withToken(`${h}.${fakeBody}.${s}`)); // promoted herself to admin
  assert.equal(err.status, 401);
});

test('requireAuth: token signed with another secret → 401', () => {
  const token = jwt.sign({ sub: '7', role: 'admin' }, 'some-other-secret-that-is-long-enough-xx', { algorithm: 'HS256' });
  assert.equal(run(auth.requireAuth, withToken(token)).status, 401);
});

test('requireAuth: "alg: none" token is rejected', () => {
  const token = jwt.sign({ sub: '7', role: 'admin' }, null, { algorithm: 'none' });
  assert.equal(run(auth.requireAuth, withToken(token)).status, 401);
});

test('requireAuth: expired token → 401 with "expired" message', () => {
  const past = Math.floor(Date.now() / 1000) - 60;
  const token = jwt.sign({ sub: '7', role: 'technician', exp: past }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  const err = run(auth.requireAuth, withToken(token));
  assert.equal(err.status, 401);
  assert.match(err.message, /expired/);
});

test('missing/short JWT_SECRET → plain Error (500), not a 401', () => {
  const saved = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'short';
  try {
    assert.throws(() => auth.signToken(mona), (err) => !err.status && /JWT_SECRET/.test(err.message));
  } finally {
    process.env.JWT_SECRET = saved;
  }
});

test('hashPassword / checkPassword', async () => {
  const hash = await auth.hashPassword('Workshop#2026');
  assert.notEqual(hash, 'Workshop#2026');
  assert.equal(await auth.checkPassword('Workshop#2026', hash), true);
  assert.equal(await auth.checkPassword('wrong', hash), false);
});

test('requireRole: right role passes, wrong role → 403, no user → 401', () => {
  const adminOnly = requireRole('admin');
  assert.equal(run(adminOnly, { user: { role: 'admin' } }), undefined);
  const err = run(adminOnly, { user: { role: 'technician' } });
  assert.equal(err.status, 403);
  assert.equal(err.code, 'FORBIDDEN');
  assert.equal(run(adminOnly, {}).status, 401);
  assert.equal(run(requireRole('admin', 'technician'), { user: { role: 'technician' } }), undefined);
});

test('requireRole: typo in a role name fails at start-up', () => {
  assert.throws(() => requireRole('admn'), /unknown role/);
  assert.throws(() => requireRole(), /at least one role/);
});
