# API contract — Service 2 (portal-service)
Owner: Engy Oraby

Base path(s): `/api/tracking`, `/api/notifications`
All errors: `{ "error": { "code": "...", "message": "...", "field": "..." } }` (`field` only on 400s about one input).
Auth: `Authorization: Bearer <JWT>` unless the endpoint says "public".
JSON uses camelCase. Money is returned as a number with 2 decimals (EGP). Times are ISO 8601 (UTC).
Updated 2026-11-27 to match the code (409 codes, camelCase, real response shapes).

## Shared rules for the public tracking endpoints
- **Customer check:** tracking code + the **last 4 digits** of the customer's phone. A wrong code,
  a badly formatted code and wrong digits all return the **same** 404, so nobody can find out
  which codes exist.
- **Rate limit (lookup only):** 5 requests per minute per IP on `GET /api/tracking/:code`, counted
  in DynamoDB `rate-limits` (atomic `ADD` on key `"<ip>#<route>#<minute>"`, `expires_at` TTL
  = now + 120 s). 6th request in the same minute → 429. The quote and rating endpoints are
  **not** rate-limited yet.
- **Status changes** (quote decision) use the shared `services/shared/statusChange.js`
  (`applyStatusChange`, which checks `statusRules.js`), write a `status_history` row with
  `changed_by = NULL` (the customer has no user account) and publish `ORDER_STATUS_CHANGED` to
  SNS `order-events` **after** the commit.
- Tracking code format: `RS-` + 6 characters (2-9, A-Z without I/O), e.g. `RS-7K4Q9P`
  (`services/shared/trackingCode.js`, shared with orders-service).
- State conflicts (the order is in the wrong state for this action) are **409** with a specific
  code; bad input is **400** `VALIDATION_ERROR`.

---

### GET /api/tracking/:code?phone=XXXX
- **Who:** public — needs a valid Cloudflare Turnstile token.
- **Request:**
  - Path `code` — tracking code, e.g. `RS-3MX8TQ`
  - Query `phone` — last 4 digits of the customer's phone, e.g. `0003`
  - Header `X-Turnstile-Token: <token from the Turnstile widget>`
    (local testing: Cloudflare's test secret in `.env.example` accepts the dummy token
    `XXXX.DUMMY.TOKEN.XXXX`)
- **Order of checks:** rate limit (429) → Turnstile (403) → `phone` (400) → order lookup (404).
- **Success 200:**
  ```json
  {
    "trackingCode": "RS-3MX8TQ",
    "status": "awaiting_approval",
    "priority": "High",
    "deviceType": "laptop",
    "deviceModel": "Dell Inspiron",
    "createdAt": "2026-11-24T14:00:00.000Z",
    "dueAt": "2026-11-26T14:00:00.000Z",
    "timeline": [
      { "fromStatus": null, "toStatus": "received", "changedAt": "…" },
      { "fromStatus": "received", "toStatus": "diagnosing", "changedAt": "…" },
      { "fromStatus": "diagnosing", "toStatus": "awaiting_approval", "changedAt": "…" }
    ],
    "quote": {
      "diagnosis": "…",
      "partsCost": 1200, "labourHours": 2, "labourRate": 150,
      "tax": 210, "total": 1710, "exceedsEstimate": true,
      "decision": "pending", "decidedAt": null
    },
    "photos": [
      { "id": 1, "url": "<pre-signed S3 URL, 15 min>", "contentType": "image/jpeg", "createdAt": "…" }
    ]
  }
  ```
  `timeline` is oldest first. `quote` is `null` when there is no quote; money values are numbers.
  Never returns the customer's name, full phone or email.
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | `phone` missing (`field: phone`) or not exactly 4 digits |
  | 403 | `FORBIDDEN` | Turnstile token missing or rejected by Cloudflare |
  | 404 | `NOT_FOUND` | code badly formatted, doesn't exist, **or** digits don't match — same message: "Tracking details not found." |
  | 429 | `RATE_LIMITED` | more than 5 lookups in a minute from this IP |
  | 500 | `INTERNAL_ERROR` | unexpected server error (generic message) |

---

### PATCH /api/tracking/:code/quote
- **Who:** public (code + last 4 phone digits). No Turnstile and no rate limit yet.
- **Request:**
  ```json
  { "phone": "0003", "decision": "approved" }
  ```
- **Validation:** `phone` exactly 4 digits; `decision` is `approved` or `rejected`.
- **Rules:** only while the order is `awaiting_approval` and its quote is `pending`.
  `approved` → order `in_repair`; `rejected` → order `returned_unrepaired`. The status change and
  `quotes.decision` / `decided_at` are saved in **one transaction**; the event is published after.
- **Success 200:**
  ```json
  { "message": "Quote approved successfully.", "trackingCode": "RS-3MX8TQ",
    "status": "in_repair", "decision": "approved" }
  ```
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | bad `phone` or `decision` |
  | 404 | `NOT_FOUND` | code / digits don't match (same message as the lookup) |
  | 409 | `NOT_AWAITING_APPROVAL` | the order is not `awaiting_approval` (e.g. already decided) |
  | 409 | `QUOTE_NOT_PENDING` | the order is awaiting approval but has no pending quote |
  | 500 | `INTERNAL_ERROR` | unexpected server error |

---

### POST /api/tracking/:code/rating
- **Who:** public (code + last 4 phone digits). No Turnstile and no rate limit yet.
- **Request:**
  ```json
  { "phone": "0001", "score": 5, "comment": "Fast and friendly." }
  ```
- **Validation:** `phone` 4 digits; `score` whole number 1–5; `comment` optional text, max 500
  characters.
- **Rules:** only when the order is `collected`, and only once per order (`ratings.order_id`
  is unique). The rating is stored with the order's `technician_id`.
- **Success 201:**
  ```json
  { "message": "Rating submitted successfully.",
    "rating": { "id": 2, "score": 5, "comment": "Fast and friendly.", "createdAt": "…" } }
  ```
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | bad `phone`, `score` or `comment` |
  | 404 | `NOT_FOUND` | code / digits don't match |
  | 409 | `NOT_COLLECTED` | the device has not been collected yet |
  | 409 | `ALREADY_RATED` | this order already has a rating |
  | 500 | `INTERNAL_ERROR` | unexpected server error |

---

### GET /api/notifications?status=
- **Who:** admin.
- **Request:** query `status` optional: `queued` | `sent` | `failed` (same list as the CHECK in
  `schema.sql`).
- **Success 200** (newest first, by `created_at`):
  ```json
  {
    "notifications": [
      { "id": 3, "orderId": 7, "trackingCode": "RS-H8N3RW", "type": "ready_for_pickup",
        "recipientEmail": "mariam@example.test", "status": "failed", "attempts": 3,
        "lastError": "Email address is not verified: mariam@example.test",
        "sentAt": null, "createdAt": "…" }
    ]
  }
  ```
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | `status` is not queued / sent / failed (`field: status`) |
  | 401 | `UNAUTHORIZED` | no token / bad or expired token |
  | 403 | `FORBIDDEN` | not an admin |
  | 500 | `INTERNAL_ERROR` | unexpected server error |

---

### POST /api/notifications/:id/attempts
- **Who:** admin. Re-queues a **failed** notification ("Retry" button).
- **Request:** no body. Path `id` = notification id (positive whole number).
- **Rules:** only when `status = failed`. Sends `{ "notificationId": <id> }` to SQS
  `notification-queue` (`NOTIFICATION_QUEUE_URL`), then sets `status = queued` and clears
  `last_error`. `attempts` is increased by the worker when it tries again.
- **Success 200:**
  ```json
  { "message": "Notification queued for retry successfully.",
    "notification": { "id": 3, "status": "queued" } }
  ```
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | `id` is not a positive whole number |
  | 401 | `UNAUTHORIZED` | no token / bad or expired token |
  | 403 | `FORBIDDEN` | not an admin |
  | 404 | `NOT_FOUND` | no notification with this id |
  | 409 | `NOT_FAILED` | only failed notifications can be retried |
  | 500 | `INTERNAL_ERROR` | unexpected server error |

**Postman:** every endpoint above is in `docs/postman/portal-service.postman_collection.json`.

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
