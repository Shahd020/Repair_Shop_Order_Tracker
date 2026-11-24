// =====================================================================
// Order events → SNS topic "order-events" (Team 02)
// Contract: docs/events.md. Consumed by send-notification (Service 2) via SQS.
//
//   const change = await applyStatusChange({ … });   // committed in the database
//   await publishOrderEvent(change);                   // THEN tell everyone
//
// Publish AFTER the commit, never inside the transaction: if we published first and the
// commit then failed, the customer would get an email about a change that never happened.
//
// If publishing fails we LOG it and return { published: false } — we do NOT throw:
//   - the status change is already saved (the database is the source of truth);
//   - throwing would show the user "failed" for something that succeeded, and their retry
//     would get 400 INVALID_TRANSITION because the order already moved;
//   - the failure is visible in the logs (CloudWatch on Lambda).
// (Fully robust alternative for later: an "outbox" table written in the same transaction
//  and published by a background job.)
// =====================================================================
const crypto = require('node:crypto');
const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');

const EVENT_TYPE = 'ORDER_STATUS_CHANGED';
let defaultClient = null;

/**
 * SNS client, created on first use. AWS_ENDPOINT_URL points at Floci (http://localhost:4566 on
 * the laptop; inside a Floci Lambda, Floci sets it to http://localhost.floci.io:4566).
 * On real AWS it is unset and the SDK uses the normal AWS endpoint.
 */
function getClient() {
  if (!defaultClient) {
    defaultClient = new SNSClient({
      region: process.env.AWS_REGION || 'us-east-1',
      endpoint: process.env.AWS_ENDPOINT_URL || undefined,
    });
  }
  return defaultClient;
}

const toIso = (value) => (value instanceof Date ? value.toISOString() : new Date(value).toISOString());

/**
 * The event exactly as documented in docs/events.md.
 * change = what applyStatusChange returned: { order, fromStatus, toStatus, changedAt, changedBy }
 */
function buildOrderEvent(change) {
  return {
    type: EVENT_TYPE,
    eventId: crypto.randomUUID(),   // lets the consumer ignore a duplicate delivery
    orderId: change.order.id,
    trackingCode: change.order.tracking_code,
    fromStatus: change.fromStatus,
    toStatus: change.toStatus,
    changedAt: toIso(change.changedAt),
    changedBy: change.changedBy,    // users.id, or null = the customer (portal)
  };
}

/**
 * Publish ORDER_STATUS_CHANGED. Never throws.
 * @returns {Promise<{published: true, messageId: string, event: object} | {published: false, event: object|null, error: string}>}
 */
async function publishOrderEvent(change, { client } = {}) {
  let event = null;
  try {
    event = buildOrderEvent(change);
    const topicArn = process.env.SNS_TOPIC_ARN;
    if (!topicArn) throw new Error('SNS_TOPIC_ARN is not set');

    const result = await (client || getClient()).send(new PublishCommand({
      TopicArn: topicArn,
      Message: JSON.stringify(event),
      // Lets subscribers filter by type later without parsing the message.
      MessageAttributes: { eventType: { DataType: 'String', StringValue: EVENT_TYPE } },
    }));
    return { published: true, messageId: result.MessageId, event };
  } catch (err) {
    // Network errors from the AWS SDK can have an EMPTY message (e.g. connection refused),
    // so fall back to the error code/name — otherwise the log line says nothing.
    const reason = err.message || err.code || err.name || 'unknown error';
    // One JSON line → easy to find in CloudWatch. No secrets in it.
    console.error(JSON.stringify({
      level: 'error',
      msg: 'ORDER_EVENT_PUBLISH_FAILED',
      orderId: event ? event.orderId : null,
      toStatus: event ? event.toStatus : null,
      error: reason,
    }));
    return { published: false, event, error: reason };
  }
}

module.exports = { publishOrderEvent, buildOrderEvent, EVENT_TYPE };
