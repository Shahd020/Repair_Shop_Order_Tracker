// Tests for events.js — run from the repo root with:  node --test
// Uses a fake SNS client, so no Floci is needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { publishOrderEvent, buildOrderEvent } = require('../events');

const change = {
  order: { id: 3, tracking_code: 'RS-3MX8TQ', status: 'in_repair' },
  fromStatus: 'awaiting_approval',
  toStatus: 'in_repair',
  changedAt: new Date('2026-11-25T10:00:00.000Z'),
  changedBy: null,
};

function fakeSns({ fail = false } = {}) {
  const sent = [];
  return {
    sent,
    async send(command) {
      if (fail) throw new Error('connect ECONNREFUSED 127.0.0.1:4566');
      sent.push(command.input);
      return { MessageId: 'msg-123' };
    },
  };
}

function quietConsole(fn) {
  const original = console.error;
  const lines = [];
  console.error = (line) => lines.push(line);
  return fn().finally(() => { console.error = original; }).then((r) => ({ r, lines }));
}

test.beforeEach(() => { process.env.SNS_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:order-events'; });

test('event has exactly the documented fields', () => {
  const e = buildOrderEvent(change);
  assert.deepEqual(Object.keys(e), ['type', 'eventId', 'orderId', 'trackingCode', 'fromStatus', 'toStatus', 'changedAt', 'changedBy']);
  assert.equal(e.type, 'ORDER_STATUS_CHANGED');
  assert.equal(e.trackingCode, 'RS-3MX8TQ');
  assert.equal(e.changedAt, '2026-11-25T10:00:00.000Z');
  assert.equal(e.changedBy, null);
  assert.match(e.eventId, /^[0-9a-f-]{36}$/);
});

test('publishes the JSON to SNS_TOPIC_ARN with an eventType attribute', async () => {
  const sns = fakeSns();
  const r = await publishOrderEvent(change, { client: sns });
  assert.equal(r.published, true);
  assert.equal(r.messageId, 'msg-123');
  assert.equal(sns.sent[0].TopicArn, process.env.SNS_TOPIC_ARN);
  assert.deepEqual(JSON.parse(sns.sent[0].Message), r.event);
  assert.equal(sns.sent[0].MessageAttributes.eventType.StringValue, 'ORDER_STATUS_CHANGED');
});

test('SNS down → does NOT throw, returns published:false and logs one JSON line', async () => {
  const { r, lines } = await quietConsole(() => publishOrderEvent(change, { client: fakeSns({ fail: true }) }));
  assert.equal(r.published, false);
  assert.match(r.error, /ECONNREFUSED/);
  const log = JSON.parse(lines[0]);
  assert.equal(log.msg, 'ORDER_EVENT_PUBLISH_FAILED');
  assert.equal(log.orderId, 3);
});

test('SNS_TOPIC_ARN missing → does NOT throw, published:false', async () => {
  delete process.env.SNS_TOPIC_ARN;
  const { r } = await quietConsole(() => publishOrderEvent(change, { client: fakeSns() }));
  assert.equal(r.published, false);
  assert.match(r.error, /SNS_TOPIC_ARN/);
});
