// Tests for the GET /api/orders filter builder - run from the repo root with:  node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildListFilters, escapeLike } = require('../services/orders.service');
const { CLOSED_STATUSES } = require('../../shared/statusRules');

test('no filters -> no WHERE, only the closed-status list as $1', () => {
  const { where, params } = buildListFilters({});
  assert.equal(where, '');
  assert.deepEqual(params, [CLOSED_STATUSES]);
});

test('status + priority become numbered placeholders, values only in params', () => {
  const { where, params } = buildListFilters({ status: 'in_repair', priority: 'High' });
  assert.equal(where, 'WHERE o.status = $2 AND o.priority = $3');
  assert.deepEqual(params.slice(1), ['in_repair', 'High']);
});

test('overdue true / false', () => {
  assert.match(buildListFilters({ overdue: true }).where, /^WHERE \(o\.due_at < NOW\(\)/);
  assert.match(buildListFilters({ overdue: false }).where, /^WHERE NOT \(o\.due_at < NOW\(\)/);
  assert.equal(buildListFilters({ overdue: undefined }).where, '');
});

test('search: one placeholder used for 5 columns, wrapped in %...%', () => {
  const { where, params } = buildListFilters({ search: 'iphone' });
  assert.equal(params[1], '%iphone%');
  assert.equal((where.match(/\$2/g) || []).length, 5);
});

test('user input never appears in the SQL text (SQL injection attempt)', () => {
  const evil = "x'; DROP TABLE repair_orders; --";
  const { where, params } = buildListFilters({ search: evil, status: evil });
  assert.ok(!where.includes('DROP TABLE'));
  assert.ok(params.some((p) => String(p).includes('DROP TABLE')));
});

test('escapeLike makes % _ and \\ literal', () => {
  assert.equal(escapeLike('50%_off\\'), '50\\%\\_off\\\\');
});
