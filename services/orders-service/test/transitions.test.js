// Tests for transitions.js (status buttons) and the quote breakdown — run from the repo root:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { manualNextStatuses, whyNotManual } = require('../services/transitions');
const { STATUSES, isAllowed } = require('../../shared/statusRules');
const { toQuote } = require('../services/orders.service');

test('buttons per status', () => {
  assert.deepEqual(manualNextStatuses('received'), ['diagnosing', 'cancelled']);
  assert.deepEqual(manualNextStatuses('diagnosing'), ['returned_unrepaired', 'cancelled']); // quote → awaiting
  assert.deepEqual(manualNextStatuses('awaiting_approval'), []);                           // customer decides
  assert.deepEqual(manualNextStatuses('in_repair'), ['ready_for_pickup']);
  assert.deepEqual(manualNextStatuses('ready_for_pickup'), ['collected']);
  for (const closed of ['collected', 'returned_unrepaired', 'cancelled']) assert.deepEqual(manualNextStatuses(closed), []);
});

test('a button is never offered for a move statusRules forbids', () => {
  for (const from of STATUSES) {
    for (const to of manualNextStatuses(from)) assert.ok(isAllowed(from, to), `${from} → ${to}`);
  }
});

test('whyNotManual explains the two non-button moves', () => {
  assert.match(whyNotManual('diagnosing', 'awaiting_approval'), /quote/);
  assert.match(whyNotManual('awaiting_approval', 'in_repair'), /customer/);
  assert.equal(whyNotManual('in_repair', 'ready_for_pickup'), null);
});

test('quote breakdown: style-guide example 850 + 2.5 h × 150 + 14% VAT = 1,396.50', () => {
  const q = toQuote({
    diagnosis: 'Screen assembly', parts_cost: '850.00', labour_hours: '2.50', labour_rate: '150.00',
    tax: '171.50', total: '1396.50', exceeds_estimate: true, decision: 'pending', decided_at: null,
  }, 1100);
  assert.equal(q.labourCost, 375);
  assert.equal(q.total, 1396.5);
  assert.equal(q.exceedsBy, 296.5);           // "Exceeds the initial estimate of 1,100.00 by 296.50"
  assert.equal(typeof q.partsCost, 'number'); // Neon returns NUMERIC as strings → converted
});

test('quote within estimate → exceedsBy 0', () => {
  const q = toQuote({ parts_cost: '450', labour_hours: '1', labour_rate: '150', tax: '84', total: '684',
    exceeds_estimate: false, decision: 'approved', decided_at: null }, 800);
  assert.equal(q.exceedsBy, 0);
});
