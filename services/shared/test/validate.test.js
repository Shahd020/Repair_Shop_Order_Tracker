// Tests for validate.js — run from services/shared with:  npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../validate');
const { AppError } = require('../errors');

/** Assert that fn throws a 400 for `field` whose message contains `text`. */
function throws400(fn, field, text) {
  assert.throws(fn, (err) => {
    assert.ok(err instanceof AppError, 'should be an AppError');
    assert.equal(err.status, 400);
    assert.equal(err.field, field);
    if (text) assert.match(err.message, new RegExp(text));
    return true;
  });
}

test('string: trims, enforces required and length', () => {
  assert.equal(v.string({ name: '  Nour Hassan ' }, 'name'), 'Nour Hassan');
  throws400(() => v.string({}, 'name', { label: 'Customer name' }), 'name', 'Customer name is required');
  throws400(() => v.string({ name: '   ' }, 'name'), 'name', 'required');
  throws400(() => v.string({ name: 42 }, 'name'), 'name', 'must be text');
  throws400(() => v.string({ name: 'x'.repeat(11) }, 'name', { max: 10 }), 'name', 'at most 10');
  assert.equal(v.string({}, 'note', { required: false }), undefined);
});

test('string: pattern with custom message', () => {
  const opts = { pattern: /^[A-Za-z0-9]{4,40}$/, patternMessage: 'Serial number must be 4–40 letters or digits.' };
  assert.equal(v.string({ serial: 'F2LXK8Q0N1' }, 'serial', opts), 'F2LXK8Q0N1');
  throws400(() => v.string({ serial: 'ab$' }, 'serial', opts), 'serial', '4–40 letters');
});

test('integer: whole numbers in range, accepts numeric strings', () => {
  assert.equal(v.integer({ jobs: '5' }, 'jobs', { min: 1, max: 10 }), 5);
  throws400(() => v.integer({ jobs: 2.5 }, 'jobs'), 'jobs', 'whole number');
  throws400(() => v.integer({ jobs: 'five' }, 'jobs'), 'jobs', 'whole number');
  throws400(() => v.integer({ jobs: 11 }, 'jobs', { min: 1, max: 10 }), 'jobs', 'between 1 and 10');
});

test('money: 0 or more, max 2 decimals', () => {
  assert.equal(v.money({ cost: 850 }, 'cost'), 850);
  assert.equal(v.money({ cost: '1396.50' }, 'cost'), 1396.5);
  throws400(() => v.money({ cost: -200 }, 'cost', { label: 'Estimate' }), 'cost', 'Estimate must be 0 or more');
  throws400(() => v.money({ cost: 10.555 }, 'cost'), 'cost', '2 decimal');
  throws400(() => v.money({ cost: 'abc' }, 'cost'), 'cost', 'must be a number');
});

test('boolean: true/false and their strings only', () => {
  assert.equal(v.boolean({ a: true }, 'a'), true);
  assert.equal(v.boolean({ a: 'false' }, 'a'), false);
  throws400(() => v.boolean({ a: 'yes' }, 'a'), 'a', 'true or false');
});

test('oneOf: exact match from a list', () => {
  assert.equal(v.oneOf({ p: 'High' }, 'p', ['Low', 'Medium', 'High']), 'High');
  throws400(() => v.oneOf({ p: 'high' }, 'p', ['Low', 'Medium', 'High'], { label: 'Priority' }), 'p', 'Priority must be one of');
});

test('email: valid and lower-cased', () => {
  assert.equal(v.email({ e: 'Mona.Adel@Shop.com ' }, 'e'), 'mona.adel@shop.com');
  throws400(() => v.email({ e: 'mona@' }, 'e'), 'e', 'valid email');
});

test('egyptianPhone: 010/011/012/015 + 8 digits', () => {
  assert.equal(v.egyptianPhone({ ph: '010 1234-5678' }, 'ph'), '01012345678');
  for (const bad of ['01312345678', '0101234567', '+201012345678', 'phone']) {
    throws400(() => v.egyptianPhone({ ph: bad }, 'ph'), 'ph', 'Egyptian mobile');
  }
});

test('id: positive whole number', () => {
  assert.equal(v.id({ id: '12' }, 'id'), 12);
  throws400(() => v.id({ id: '0' }, 'id'), 'id', 'between 1');
  throws400(() => v.id({ id: 'abc' }, 'id'), 'id', 'whole number');
});

test('allowOnly: rejects unexpected fields', () => {
  assert.doesNotThrow(() => v.allowOnly({ a: 1 }, ['a', 'b']));
  throws400(() => v.allowOnly({ a: 1, status: 'collected' }, ['a']), 'status', 'Unknown field "status"');
});

test('requireJson: 415 for non-JSON, 400 for non-object, passes valid JSON', () => {
  const run = (headers, body) => { let out = 'not called'; v.requireJson({ headers, body }, {}, (err) => { out = err; }); return out; };
  assert.equal(run({ 'content-type': 'application/json; charset=utf-8' }, { a: 1 }), undefined);
  assert.equal(run({ 'content-type': 'text/plain' }, 'hi').status, 415);
  assert.equal(run({}, undefined).status, 415);
  assert.equal(run({ 'content-type': 'application/json' }, [1, 2]).status, 400);
});
