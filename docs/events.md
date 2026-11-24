# Event contract — `ORDER_STATUS_CHANGED` (Team 02)

Owner: Shahd (shared code). Producers: orders-service (Service 1) and portal-service (Service 2).
Consumer: Lambda `send-notification` (Service 2).

```
status change committed in Neon
        │  publishOrderEvent(change)          services/shared/events.js
        ▼
SNS topic  order-events
        │  subscription (raw message delivery OFF)
        ▼
SQS queue  notification-queue ── 3 failed receives ──► notification-dlq
        │  event source mapping (Phase 4)
        ▼
Lambda  send-notification  → emailService → SES
```

## The event (the SNS `Message`, a JSON string)
```json
{
  "type": "ORDER_STATUS_CHANGED",
  "eventId": "322fe936-b7d1-4d78-98a9-c1dc47dfb559",
  "orderId": 3,
  "trackingCode": "RS-3MX8TQ",
  "fromStatus": "awaiting_approval",
  "toStatus": "in_repair",
  "changedAt": "2026-11-24T21:12:19.703Z",
  "changedBy": null
}
```
| Field | Type | Meaning |
|---|---|---|
| `type` | string | always `ORDER_STATUS_CHANGED` (also sent as SNS message attribute `eventType`) |
| `eventId` | string (UUID) | unique per event — SQS may deliver a message twice; skip an `eventId` you already handled |
| `orderId` | number | `repair_orders.id` |
| `trackingCode` | string | `RS-` + 6 characters |
| `fromStatus` / `toStatus` | string | statuses from `services/shared/statusRules.js` |
| `changedAt` | string (ISO 8601, UTC) | same time as the `status_history` row |
| `changedBy` | number \| null | `users.id` of the staff member, or `null` = the customer (portal) |

The event carries **no personal data** (no name, phone or email). `send-notification` looks up the
recipient email in the database by `orderId`.

## How `send-notification` reads it
Raw message delivery is **OFF**, so each SQS record body is SNS's JSON wrapper and our event is a
**string inside it** — parse twice:
```js
exports.handler = async (sqsEvent) => {
  for (const record of sqsEvent.Records) {
    const event = JSON.parse(JSON.parse(record.body).Message);
    if (event.type !== 'ORDER_STATUS_CHANGED') continue;
    // event.toStatus: awaiting_approval → "Your quote is ready",
    //                 ready_for_pickup → "Ready for pickup",
    //                 returned_unrepaired → "Device returned unrepaired"; others: no email
  }
};
```
Throw from the handler if sending fails → SQS redelivers; after **3** failed receives the message
moves to `notification-dlq`.

## How to produce it (both services)
Always the shared pair — never update `repair_orders.status` by hand:
```js
const db = require('../../shared/db');
const { applyStatusChange } = require('../../shared/statusChange');
const { publishOrderEvent } = require('../../shared/events');

// 1. change the status (one transaction: lock → statusRules check → update → status_history)
const change = await applyStatusChange({ orderId, toStatus: 'ready_for_pickup', changedBy: req.user.id });

// 2. AFTER the commit, publish (never throws; logs ORDER_EVENT_PUBLISH_FAILED if SNS is down)
await publishOrderEvent(change);
```

**Extra work in the same transaction** (e.g. the customer's quote decision in portal-service —
quote and status must change together or not at all):
```js
const toStatus = decision === 'approved' ? 'in_repair' : 'returned_unrepaired';
const change = await db.withTransaction(async (client) => {
  const c = await applyStatusChange({ orderId, toStatus, changedBy: null, client }); // null = customer
  await client.query(
    "UPDATE quotes SET decision = $2, decided_at = NOW() WHERE order_id = $1 AND decision = 'pending'",
    [orderId, decision],
  );
  return c;
});
await publishOrderEvent(change);
```

## Why publish after the commit, and why a failed publish doesn't fail the request
- **After the commit:** if we published first and the commit then failed, the customer would get an
  email about a change that never happened.
- **No throw on failure:** the change is already saved (the database is the source of truth).
  Throwing would show "failed" for something that succeeded, and a retry would get
  `400 INVALID_TRANSITION` because the order already moved. The failure is logged as one JSON line
  (`ORDER_EVENT_PUBLISH_FAILED`) for CloudWatch.
- **Possible later improvement:** an *outbox* table written in the same transaction and published
  by a background job, so no event can ever be lost.

## Configuration
| Variable | Local value | Notes |
|---|---|---|
| `SNS_TOPIC_ARN` | `arn:aws:sns:us-east-1:000000000000:order-events` | from `.env` / secret `repair-shop/config` |
| `AWS_ENDPOINT_URL` | `http://localhost:4566` | inside a Floci Lambda, Floci sets `http://localhost.floci.io:4566` |
| `AWS_REGION` | `us-east-1` | |
