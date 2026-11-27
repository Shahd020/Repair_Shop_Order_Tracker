// Tests for quoteMath.js and the "who may act" rule — run from the repo root:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { computeQuote } = require('../services/quoteMath');
const { assertMayActOn } = require('../services/orders.service');

test('style guide example: 850 + 2.5 h × 150 + 14% VAT = 1,396.50 (exceeds 1,100)', () => {
  const q = computeQuote({ partsCost: 850, labourHours: 2.5, isWarranty: false, initialEstimate: 1100 });
  assert.deepEqual(
    [q.labourRate, q.labourCost, q.subtotal, q.tax, q.total, q.exceedsEstimate],
    [150, 375, 1225, 171.5, 1396.5, true],
  );
});

test('seed example: 1200 + 2 h × 150 → 1,710.00', () => {
  const q = computeQuote({ partsCost: 1200, labourHours: 2, isWarranty: false, initialEstimate: 2000 });
  assert.equal(q.total, 1710);
  assert.equal(q.exceedsEstimate, false);
});

test('warranty: labour is free, parts + VAT still charged', () => {
  const q = computeQuote({ partsCost: 300, labourHours: 3, isWarranty: true, initialEstimate: 0 });
  assert.deepEqual([q.labourRate, q.labourCost, q.tax, q.total], [0, 0, 42, 342]);
});

test('no floating-point dust in money (0.1 + 0.2 style)', () => {
  const q = computeQuote({ partsCost: 0.1, labourHours: 0.02, isWarranty: false, initialEstimate: 100 });
  assert.equal(q.subtotal, 3.1);            // 0.10 + 3.00, not 3.1000000000000005
  assert.equal(q.total, 3.53);              // tax 0.434 → 0.43
});

test('total exactly equal to the estimate does NOT exceed it', () => {
  const q = computeQuote({ partsCost: 100, labourHours: 0, isWarranty: false, initialEstimate: 114 });
  assert.equal(q.total, 114);
  assert.equal(q.exceedsEstimate, false);
});

test('assertMayActOn: admin any order, technician only their own', () => {
  const order = { technician_user_id: 5 };
  assert.doesNotThrow(() => assertMayActOn(order, { id: 1, role: 'admin' }));
  assert.doesNotThrow(() => assertMayActOn(order, { id: 5, role: 'technician' }));
  assert.throws(() => assertMayActOn(order, { id: 2, role: 'technician' }), (e) => e.status === 403);
  assert.throws(() => assertMayActOn({ technician_user_id: null }, { id: 2, role: 'technician' }), (e) => e.status === 403);
});
