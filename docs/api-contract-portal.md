# API contract — Service 2 (portal-service)
Owner: Engy Oraby

Base path(s): `/api/tracking`, `/api/notifications`
All errors: `{ "error": { "code": "...", "message": "...", "field": "..." } }` (`field` only on 400s about one input).
Auth: `Authorization: Bearer <JWT>` unless the endpoint says "public".
JSON uses camelCase. Money is returned as a number with 2 decimals (EGP). Times are ISO 8601 (UTC).
Items marked **(proposed)** are details the project spec leaves open — confirm them while building.

## Shared rules for the public tracking endpoints
- **Customer check:** tracking code + the **last 4 digits** of the customer's phone. A wrong code
  and wrong digits return the **same** 404 message, so nobody can find out which codes exist.
- **Rate limit:** 5 requests per minute per IP **per route**, counted in DynamoDB `rate-limits`
  (atomic `ADD` on key `"<ip>#<route>"`, `expires_at` TTL = 60 s). 6th request → 429.
- **Status changes** use the shared `services/shared/statusRules.js` (`assertTransition`), write a
  `status_history` row with `changed_by = NULL` (the customer has no user account) and publish
  `ORDER_STATUS_CHANGED` to SNS `order-events`.
- Tracking code format: `RS-` + 6 characters (2-9, A-Z without I/O), e.g. `RS-7K4Q9P`.

---

### GET /api/tracking/:code?phone=XXXX
- **Who:** public — needs a valid Cloudflare Turnstile token.
- **Request:**
  - Path `code` — tracking code, e.g. `RS-3MX8TQ`
  - Query `phone` — last 4 digits of the customer's phone, e.g. `0003`
  - Header `X-Turnstile-Token: <token from the Turnstile widget>`
- **Validation:** `code` matches `^RS-[2-9A-HJ-NP-Z]{6}$` (400, field `code`);
  `phone` is exactly 4 digits (400, field `phone`); Turnstile token present and accepted by
  Cloudflare's `siteverify` (see errors).
- **Success 200:**
  ```json
  {
    "trackingCode": "RS-3MX8TQ",
    "device": { "type": "laptop", "model": "Dell Inspiron" },
    "status": "awaiting_approval",
    "headline": "Your Dell Inspiron is waiting for your approval",
    "steps": [
      { "status": "received", "state": "done" },
      { "status": "diagnosing", "state": "done" },
      { "status": "awaiting_approval", "state": "current" },
      { "status": "in_repair", "state": "upcoming" },
      { "status": "ready_for_pickup", "state": "upcoming" },
      { "status": "collected", "state": "upcoming" }
    ],
    "dueAt": "2026-11-25T10:00:00.000Z",
    "quote": {
      "diagnosis": "…",
      "partsCost": 1200.00, "labourHours": 2.00, "labourRate": 150.00,
      "tax": 210.00, "total": 1710.00, "exceedsEstimate": true,
      "decision": "pending", "decidedAt": null
    },
    "canRate": false,
    "rating": null
  }
  ```
  `quote` is `null` when there is no quote. `canRate` is true only when `status = collected` and
  no rating exists. Side exits (`returned_unrepaired`, `cancelled`) show `steps` up to that status.
  Never returns the customer's name, full phone or email.
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | bad code format (`field: code`) or phone not 4 digits (`field: phone`) |
  | 403 | `TURNSTILE_FAILED` **(proposed)** | token missing, expired or rejected by Cloudflare |
  | 404 | `NOT_FOUND` | code doesn't exist **or** digits don't match — same message: "We couldn't find a repair with that code and phone number." |
  | 429 | `RATE_LIMITED` | more than 5 requests in a minute from this IP on this route |
  | 500 | `INTERNAL_ERROR` | unexpected server error (generic message) |

---

### PATCH /api/tracking/:code/quote
- **Who:** public (code + last 4 phone digits). Rate-limited like the lookup.
  Turnstile: not required **(proposed)** — the lookup already passed it and the action is limited
  by code + phone + rate limit.
- **Request:**
  ```json
  { "phone": "0003", "decision": "approved" }
  ```
- **Validation:** `phone` exactly 4 digits (`field: phone`); `decision` is `approved` or
  `rejected` (`field: decision`); no other fields (`allowOnly`).
- **Rules:** only while the order is `awaiting_approval` and the quote is `pending`.
  `approved` → order `in_repair`; `rejected` → order `returned_unrepaired`
  (via `statusRules.assertTransition`). Sets `quotes.decision` and `decided_at`.
- **Success 200:**
  ```json
  { "trackingCode": "RS-3MX8TQ", "status": "in_repair",
    "quote": { "decision": "approved", "decidedAt": "2026-11-24T12:30:00.000Z" } }
  ```
- **Errors:** 400 `VALIDATION_ERROR` · 404 `NOT_FOUND` (same message as the lookup) ·
  409 `QUOTE_NOT_PENDING` — order not awaiting approval / already decided ·
  429 `RATE_LIMITED` · 500 `INTERNAL_ERROR`

---

### POST /api/tracking/:code/rating
- **Who:** public (code + last 4 phone digits). Rate-limited.
- **Request:**
  ```json
  { "phone": "0001", "score": 5, "comment": "Fast and friendly." }
  ```
- **Validation:** `phone` 4 digits; `score` whole number 1–5 (`field: score`);
  `comment` optional text, max 500 characters (`field: comment`); no other fields.
- **Rules:** only when the order is `collected`, and only once per order (`ratings.order_id`
  is unique). The rating is stored with the order's `technician_id`.
- **Success 201:**
  ```json
  { "trackingCode": "RS-7K4Q9P", "score": 5, "comment": "Fast and friendly.", "createdAt": "…" }
  ```
- **Errors:** 400 `VALIDATION_ERROR` · 404 `NOT_FOUND` ·
  409 `NOT_COLLECTED` — device not collected yet · 409 `ALREADY_RATED` ·
  429 `RATE_LIMITED` · 500 `INTERNAL_ERROR`

---

### GET /api/notifications?status=
- **Who:** admin.
- **Request:** query `status` optional: `queued` | `sent` | `failed` (`field: status`).
- **Success 200** (newest first, by `created_at`):
  ```json
  [
    { "id": 2, "orderId": 7, "trackingCode": "RS-H8N3RW", "type": "ready_for_pickup",
      "recipientEmail": "mariam@example.test", "status": "failed", "attempts": 3,
      "lastError": "Email address is not verified: mariam@example.test",
      "sentAt": null, "createdAt": "…" }
  ]
  ```
- **Errors:** 400 `VALIDATION_ERROR` (bad status) · 401 `UNAUTHORIZED` · 403 `FORBIDDEN` (not admin) · 500

---

### POST /api/notifications/:id/attempts
- **Who:** admin. Re-queues a **failed** notification ("Retry" button).
- **Request:** no body. Path `id` = notification id (positive whole number, `field: id`).
- **Rules:** only when `status = failed`. Sets `status = queued`, clears `last_error`, and sends
  a message to SQS `notification-queue` (`NOTIFICATION_QUEUE_URL`). `attempts` is increased by the
  worker when it tries again.
- **Success 201** (a new attempt was created):
  ```json
  { "id": 2, "status": "queued", "attempts": 3 }
  ```
- **Errors:** 400 `VALIDATION_ERROR` · 401 · 403 · 404 `NOT_FOUND` ·
  409 `NOT_FAILED` — only failed notifications can be retried · 500

---

## Background work (not HTTP)

### Events on SNS `order-events` (consumed from SQS `notification-queue`)
Raw message delivery is OFF: `const event = JSON.parse(JSON.parse(record.body).Message);`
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

### Lambda `send-notification` (SQS trigger)
| `toStatus` | `notifications.type` | Email subject |
|---|---|---|
| `awaiting_approval` | `quote_ready` | Your quote is ready |
| `ready_for_pickup` | `ready_for_pickup` | Ready for pickup |
| `returned_unrepaired` | `returned_unrepaired` | Device returned unrepaired |
Other statuses: no email. Sends through `services/shared/emailService.js` (SES), then sets
`status sent / failed`, `attempts`, `last_error`, `sent_at`. On error the Lambda throws, so SQS
retries; after **3** failed receives the message moves to `notification-dlq`.

### Lambda `pickup-reminders` (EventBridge Scheduler, daily 09:00)
Orders in `ready_for_pickup` (time taken from the `status_history` row with
`to_status = ready_for_pickup`):
- waiting **> 3 days** → reminder email, type `pickup_reminder` (once)
- waiting **> 7 days** → second reminder, type `pickup_reminder_final` (once), and
  `repair_orders.possibly_abandoned = true`
