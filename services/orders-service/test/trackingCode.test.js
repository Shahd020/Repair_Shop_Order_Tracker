// Tests for trackingCode.js — run from the repo root with:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { generateTrackingCode, isValidTrackingCode, ALPHABET } = require('../services/trackingCode');

test('format is RS- + 6 allowed characters', () => {
  for (let i = 0; i < 1000; i += 1) {
    assert.match(generateTrackingCode(), /^RS-[2-9A-HJ-NP-Z]{6}$/);
  }
});

test('never contains the look-alike characters 0, O, 1, I', () => {
  assert.doesNotMatch(ALPHABET, /[01OI]/);
  for (let i = 0; i < 1000; i += 1) assert.doesNotMatch(generateTrackingCode().slice(3), /[01OI]/);
});

test('codes are random (1000 codes, practically no repeats)', () => {
  const codes = new Set(Array.from({ length: 1000 }, generateTrackingCode));
  assert.ok(codes.size >= 999);
});

test('isValidTrackingCode', () => {
  assert.equal(isValidTrackingCode('RS-7K4Q9P'), true);
  assert.equal(isValidTrackingCode('RS-7K4Q9O'), false); // O not allowed
  assert.equal(isValidTrackingCode('REP-1001'), false);
  assert.equal(isValidTrackingCode(42), false);
});
