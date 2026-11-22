// Tests for db.js — run from services/shared with:  npm test
// The live test only runs when DATABASE_URL is set (e.g. DATABASE_URL=... npm test).
const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../db');

test('without DATABASE_URL: clear error, no crash at load time', async () => {
  const saved = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  db._reset();
  try {
    await assert.rejects(() => db.query('SELECT 1'), /DATABASE_URL is not set/);
  } finally {
    if (saved !== undefined) process.env.DATABASE_URL = saved;
    db._reset();
  }
});

test('live: connects to Neon and runs a parameterised query', { skip: !process.env.DATABASE_URL && 'DATABASE_URL not set' }, async () => {
  assert.ok(await db.checkConnection());
  const row = await db.queryOne('SELECT $1::int + $2::int AS sum', [2, 3]);
  assert.equal(row.sum, 5);
  const [a, b] = await db.transaction([{ text: 'SELECT 1 AS one' }, { text: 'SELECT $1::text AS t', params: ['ok'] }]);
  assert.equal(a[0].one, 1);
  assert.equal(b[0].t, 'ok');
});
