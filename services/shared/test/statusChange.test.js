// Tests for statusChange.js — run from the repo root with:  node --env-file=.env --test
// Unit tests use a fake client; the live tests use real Neon inside a transaction that is
// ALWAYS rolled back, so no data changes (they run only when DATABASE_URL is set).
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyStatusChange } = require('../statusChange');

/** Fake transaction client: answers like Postgres and records every query. */
function fakeClient(currentStatus) {
  const calls = [];
  return {
    calls,
    async query(text, params) {
      calls.push({ text: text.replace(/\s+/g, ' ').trim(), params });
      if (text.includes('FOR UPDATE')) return { rows: currentStatus ? [{ id: params[0], status: currentStatus }] : [] };
      if (text.includes('UPDATE repair_orders')) return { rows: [{ id: params[0], status: params[1], tracking_code: 'RS-7K4Q9P' }] };
      if (text.includes('INSERT INTO status_history')) return { rows: [{ changed_at: '2026-11-25T10:00:00.000Z' }] };
      throw new Error(`unexpected query: ${text}`);
    },
  };
}

test('allowed move: lock → update → history, returns from/to', async () => {
  const client = fakeClient('in_repair');
  const r = await applyStatusChange({ orderId: 5, toStatus: 'ready_for_pickup', changedBy: 2, client });
  assert.deepEqual([r.fromStatus, r.toStatus, r.changedBy], ['in_repair', 'ready_for_pickup', 2]);
  assert.equal(r.order.status, 'ready_for_pickup');
  assert.match(client.calls[0].text, /FOR UPDATE/);
  assert.match(client.calls[1].text, /UPDATE repair_orders/);
  assert.deepEqual(client.calls[1].params, [5, 'ready_for_pickup', false]); // not collected
  assert.deepEqual(client.calls[2].params, [5, 2, 'in_repair', 'ready_for_pickup']);
});

test('collected → collected_at flag is true', async () => {
  const client = fakeClient('ready_for_pickup');
  await applyStatusChange({ orderId: 5, toStatus: 'collected', changedBy: 2, client });
  assert.equal(client.calls[1].params[2], true);
});

test('customer change: changedBy null is stored as NULL', async () => {
  const client = fakeClient('awaiting_approval');
  const r = await applyStatusChange({ orderId: 3, toStatus: 'in_repair', changedBy: null, client });
  assert.equal(r.changedBy, null);
  assert.equal(client.calls[2].params[1], null);
});

test('forbidden move → 400 INVALID_TRANSITION, nothing written', async () => {
  const client = fakeClient('received');
  await assert.rejects(applyStatusChange({ orderId: 5, toStatus: 'collected', changedBy: 1, client }),
    (err) => err.status === 400 && err.code === 'INVALID_TRANSITION');
  assert.equal(client.calls.length, 1); // only the SELECT ran
});

test('unknown order → 404', async () => {
  await assert.rejects(applyStatusChange({ orderId: 999, toStatus: 'diagnosing', changedBy: 1, client: fakeClient(null) }),
    (err) => err.status === 404);
});

test('bad input → 400 for orderId, programming error for changedBy', async () => {
  await assert.rejects(applyStatusChange({ orderId: 0, toStatus: 'diagnosing', client: fakeClient('received') }),
    (err) => err.status === 400 && err.field === 'id');
  await assert.rejects(applyStatusChange({ orderId: 1, toStatus: 'diagnosing', changedBy: 'admin', client: fakeClient('received') }),
    /changedBy/);
});

// ---------- live (rolled back) ----------
const live = { skip: !process.env.DATABASE_URL && 'DATABASE_URL not set' };

async function inRolledBackTransaction(work) {
  const ws = require('ws');
  const { Client, neonConfig } = require('@neondatabase/serverless');
  if (!neonConfig.webSocketConstructor) neonConfig.webSocketConstructor = ws;
  const client = new Client(process.env.DATABASE_URL);
  await client.connect();
  try {
    await client.query('BEGIN');
    await work(client);
  } finally {
    await client.query('ROLLBACK'); // always undo
    await client.end();
  }
}

test('live: ready_for_pickup → collected sets collected_at and writes history (rolled back)', live, async () => {
  const db = require('../db');
  const before = await db.queryOne("SELECT id, status, collected_at FROM repair_orders WHERE tracking_code = 'RS-H8N3RW'");
  assert.equal(before.status, 'ready_for_pickup');

  await inRolledBackTransaction(async (client) => {
    const r = await applyStatusChange({ orderId: before.id, toStatus: 'collected', changedBy: 1, client });
    assert.equal(r.order.status, 'collected');
    assert.ok(r.order.collected_at, 'collected_at set');
    const h = await client.query(
      'SELECT from_status, to_status, changed_by FROM status_history WHERE order_id = $1 ORDER BY id DESC LIMIT 1', [before.id]);
    assert.deepEqual(h.rows[0], { from_status: 'ready_for_pickup', to_status: 'collected', changed_by: 1 });
  });

  const after = await db.queryOne('SELECT status, collected_at FROM repair_orders WHERE id = $1', [before.id]);
  assert.deepEqual(after, { status: 'ready_for_pickup', collected_at: null }); // rollback worked
});

test('live: forbidden move is refused by the real database flow (rolled back)', live, async () => {
  const db = require('../db');
  const order = await db.queryOne("SELECT id FROM repair_orders WHERE tracking_code = 'RS-W5G8DT'"); // diagnosing
  await inRolledBackTransaction(async (client) => {
    await assert.rejects(applyStatusChange({ orderId: order.id, toStatus: 'collected', changedBy: 1, client }),
      (err) => err.code === 'INVALID_TRANSITION');
  });
});
