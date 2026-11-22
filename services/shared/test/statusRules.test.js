// Tests for statusRules.js — run from services/shared with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const rules = require('../statusRules');

// Every allowed move, written out by hand from the project spec.
const ALLOWED = [
  ['received', 'diagnosing'],
  ['received', 'cancelled'],
  ['diagnosing', 'awaiting_approval'],
  ['diagnosing', 'returned_unrepaired'],
  ['diagnosing', 'cancelled'],
  ['awaiting_approval', 'in_repair'],
  ['awaiting_approval', 'returned_unrepaired'],
  ['in_repair', 'ready_for_pickup'],
  ['ready_for_pickup', 'collected'],
];

test('all 8 statuses exist', () => {
  assert.equal(rules.STATUSES.length, 8);
});

test('every allowed move is allowed', () => {
  for (const [from, to] of ALLOWED) assert.equal(rules.isAllowed(from, to), true, `${from} → ${to}`);
});

test('EVERY other combination is rejected (8 × 8 = 64 checked)', () => {
  const allowed = new Set(ALLOWED.map(([f, t]) => `${f}>${t}`));
  for (const from of rules.STATUSES) {
    for (const to of rules.STATUSES) {
      if (!allowed.has(`${from}>${to}`)) assert.equal(rules.isAllowed(from, to), false, `${from} → ${to}`);
    }
  }
});

test('nextStatuses lists the next buttons to show', () => {
  assert.deepEqual(rules.nextStatuses('received'), ['diagnosing', 'cancelled']);
  assert.deepEqual(rules.nextStatuses('collected'), []);
  assert.deepEqual(rules.nextStatuses('nonsense'), []);
});

test('nextStatuses returns a copy (callers cannot break the rules)', () => {
  rules.nextStatuses('received').push('collected');
  assert.equal(rules.isAllowed('received', 'collected'), false);
});

test('closed statuses', () => {
  assert.deepEqual([...rules.CLOSED_STATUSES].sort(), ['cancelled', 'collected', 'returned_unrepaired']);
  assert.equal(rules.isClosed('in_repair'), false);
});

test('assertTransition: 400 INVALID_TRANSITION for a skipped step', () => {
  assert.throws(() => rules.assertTransition('received', 'collected'),
    (err) => err.status === 400 && err.code === 'INVALID_TRANSITION');
  assert.doesNotThrow(() => rules.assertTransition('in_repair', 'ready_for_pickup'));
});

test('assertTransition: 400 VALIDATION_ERROR on field "status" for an unknown status', () => {
  assert.throws(() => rules.assertTransition('received', 'fixed'),
    (err) => err.status === 400 && err.code === 'VALIDATION_ERROR' && err.field === 'status');
});
