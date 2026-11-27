# API contract — Service 1 (orders-service)
Owner: Shahd Moharam

Base path(s): `/api/auth`, `/api/orders`
All errors: `{ "error": { "code": "...", "message": "...", "field": "..." } }` (`field` only on 400s about one input).
Auth: `Authorization: Bearer <JWT>` unless the endpoint says "public".
Local base URL: `http://localhost:3001`. JSON uses camelCase. Every POST/PATCH needs
`Content-Type: application/json` (otherwise 415) and rejects unknown fields (400).

## Endpoints

### POST /api/auth/login
- **Who:** public — this is how staff get a token.
- **Request:** `Content-Type: application/json`
  ```json
  { "email": "admin@repairshop.test", "password": "<seed test password>" }
  ```
- **Validation:** `email` required, valid format, lower-cased (`field: email`); `password` required
  text, max 128 characters, used exactly as typed (`field: password`); no other fields.
- **Success 200:**
  ```json
  {
    "token": "eyJhbGciOiJIUzI1NiIs…",
    "expiresIn": "8h",
    "user": { "id": 1, "name": "System Administrator", "email": "admin@repairshop.test",
              "role": "admin", "technicianId": null }
  }
  ```
  `technicianId` is the id in the `technicians` table (null for admins). The token holds
  `sub` (user id), `role`, `name`; send it as `Authorization: Bearer <token>`.
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | email/password missing or invalid (`field`), unknown field |
  | 400 | `INVALID_JSON` | body is not valid JSON |
  | 401 | `UNAUTHORIZED` | wrong email **or** wrong password — same message: "Email or password is incorrect." |
  | 415 | `UNSUPPORTED_MEDIA_TYPE` | body not sent as JSON |
  | 500 | `INTERNAL_ERROR` | unexpected server error (generic message) |
<!-- Copy this block per endpoint.

### METHOD /api/path
- **Who:** admin | technician | public
- **Request:** headers, query params, JSON body (with an example)
- **Success:** status + example response body
- **Errors:** status + code + when it happens
-->

---

### POST /api/orders
- **Who:** admin (`Authorization: Bearer <token>`).
- **Request:** `Content-Type: application/json`
  ```json
  {
    "customerName": "Nour Hassan",
    "customerPhone": "01012345678",
    "customerEmail": "nour@example.com",
    "deviceType": "phone",
    "deviceModel": "iPhone 13",
    "serialNumber": "F2LXK8Q0N1",
    "issueDescription": "Cracked screen",
    "priority": "Medium",
    "initialEstimate": 1100
  }
  ```
- **Validation (400, `field` = the input name):**
  | Field | Rule |
  |---|---|
  | `customerName` | required text, 2–100 characters |
  | `customerPhone` | required Egyptian mobile: 010/011/012/015 + 8 digits (spaces/dashes removed) |
  | `customerEmail` | optional, valid email (lower-cased) |
  | `deviceType` | `phone` \| `laptop` \| `tablet` \| `console` |
  | `deviceModel` | required text, max 100 |
  | `serialNumber` | 4–40 letters, digits or dashes; stored in CAPITALS |
  | `issueDescription` | required text, 5–1000 |
  | `priority` | `Low` \| `Medium` \| `High` |
  | `initialEstimate` | number ≥ 0, max 2 decimals (EGP) |
  | any other field | rejected: `Unknown field "…"` |
- **Rules:**
  - Customer found by `customerPhone`; created only if none exists (an existing customer's
    name/email are kept as they are).
  - `trackingCode` = `RS-` + 6 random characters from `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`.
  - `status` = `received`; `dueAt` = now + 2 days (High) / 4 (Medium) / 7 (Low).
  - `isWarranty` = true if an order with the same serial number was **collected in the last 30 days**.
  - A `status_history` row (`null → received`, by this admin) is written in the same statement.
- **Success 201:**
  ```json
  {
    "id": 13, "trackingCode": "RS-3HQ356", "status": "received", "priority": "High",
    "isWarranty": true, "isOverdue": false,
    "device": { "type": "phone", "model": "iPhone 13", "serialNumber": "SN-PHONE-001" },
    "issueDescription": "Screen flickers again", "initialEstimate": 500,
    "customer": { "id": 7, "name": "Test Customer", "phone": "01099990001", "email": "test@example.test" },
    "technician": null,
    "dueAt": "2026-11-26T20:02:55.228Z", "createdAt": "2026-11-24T20:02:55.228Z", "collectedAt": null
  }
  ```
  `technician` is `{ "id": 2, "name": "Omar Ali" }` once assigned (Service 3), else `null`.
- **Errors:** 400 `VALIDATION_ERROR` / `INVALID_JSON` · 401 `UNAUTHORIZED` (no/invalid/expired
  token) · 403 `FORBIDDEN` (technician) · 415 `UNSUPPORTED_MEDIA_TYPE` · 500 `INTERNAL_ERROR`

---

### GET /api/orders?status=&priority=&overdue=&search=
- **Who:** admin, technician.
- **Query (all optional, can be combined):**
  | Param | Values |
  |---|---|
  | `status` | one of the 8 statuses (exact, lower-case), e.g. `in_repair` |
  | `priority` | `Low` \| `Medium` \| `High` |
  | `overdue` | `true` = open orders past `dueAt`; `false` = all others |
  | `search` | 1–100 characters; case-insensitive "contains" on tracking code, customer name, phone, serial number, device model. `%` and `_` are searched literally |
  | anything else | 400 `Unknown field "…"` (catches typos like `prioirty`) |
- **Sorting:** open orders first → overdue first → nearest `dueAt` first. Max 500 rows.
- **Success 200:**
  ```json
  {
    "orders": [
      { "id": 12, "trackingCode": "RS-B7F4NQ", "status": "ready_for_pickup", "priority": "Low",
        "isWarranty": false, "isOverdue": true,
        "device": { "type": "laptop", "model": "MacBook Air", "serialNumber": "SN-LAPTOP-004" },
        "issueDescription": "Trackpad not working", "initialEstimate": 1600,
        "customer": { "id": 6, "name": "Farida Ahmed", "phone": "01010000006", "email": "farida@example.test" },
        "technician": { "id": 2, "name": "Omar Ali" },
        "dueAt": "…", "createdAt": "…", "collectedAt": null }
    ],
    "summary": { "total": 15, "open": 11, "overdue": 2, "awaitingApproval": 1, "readyForPickup": 2 }
  }
  ```
  `summary` always counts **all** orders (not just the filtered ones) — for the top bar
  "11 open · 2 overdue", the summary boxes and the sidebar count. `awaitingApproval` /
  `readyForPickup` = orders currently in that status.
- **Errors:** 400 `VALIDATION_ERROR` (bad value or unknown param, with `field`) ·
  401 `UNAUTHORIZED` · 403 `FORBIDDEN` · 500 `INTERNAL_ERROR`

---

### GET /api/orders/:id
- **Who:** admin, technician.
- **Request:** path `id` = order id (positive whole number, else 400 `field: id`).
- **Success 200:** the order (same fields as in the list) **plus**:
  ```json
  {
    "id": 3, "trackingCode": "RS-3MX8TQ", "status": "awaiting_approval", "…": "…",
    "statusHistory": [
      { "fromStatus": "diagnosing", "toStatus": "awaiting_approval", "changedAt": "…",
        "changedBy": { "id": 3, "name": "Omar Ali" } },
      { "fromStatus": "received", "toStatus": "diagnosing", "changedAt": "…",
        "changedBy": { "id": 3, "name": "Omar Ali" } },
      { "fromStatus": null, "toStatus": "received", "changedAt": "…",
        "changedBy": { "id": 1, "name": "System Administrator" } }
    ],
    "quote": {
      "diagnosis": "…", "partsCost": 1200, "labourHours": 2, "labourRate": 150, "labourCost": 300,
      "tax": 210, "total": 1710, "exceedsEstimate": true, "exceedsBy": 210,
      "decision": "pending", "decidedAt": null
    },
    "nextStatuses": []
  }
  ```
  - `statusHistory` is **newest first**. `changedBy: null` = the customer (portal decision).
  - `quote` is `null` until a quote exists. `exceedsBy` = total − initial estimate (0 if within).
  - `nextStatuses` = the status buttons staff may use (PATCH `/api/orders/:id/status`):
    | Current status | `nextStatuses` |
    |---|---|
    | received | diagnosing, cancelled |
    | diagnosing | returned_unrepaired, cancelled — *awaiting_approval only by creating a quote* |
    | awaiting_approval | none — *the customer approves/rejects in the portal* |
    | in_repair | ready_for_pickup |
    | ready_for_pickup | collected |
    | collected, returned_unrepaired, cancelled | none |
- **Errors:** 400 `VALIDATION_ERROR` (`field: id`) · 401 `UNAUTHORIZED` · 403 `FORBIDDEN` ·
  404 `NOT_FOUND` "Order not found." · 500 `INTERNAL_ERROR`

---

## Who may change an order (PATCH status, POST quote)
- **admin:** any order.
- **technician:** only orders **assigned to them** (`repair_orders.technician_id` → their user), else
  403 "You can only update orders assigned to you."
- **Cancelling** is admin-only (403 "Only an admin can cancel an order.").
- Both endpoints lock the order row (`SELECT … FOR UPDATE`) inside one transaction, change the
  status with `services/shared/statusChange.js` (writes `status_history`), and **after the commit**
  publish `ORDER_STATUS_CHANGED` (see `docs/events.md`). `eventPublished: false` in the response
  means the change is saved but SNS was unreachable (logged as `ORDER_EVENT_PUBLISH_FAILED`).

### PATCH /api/orders/:id/status
- **Who:** admin; technician for their own orders.
- **Request:** `Content-Type: application/json`
  ```json
  { "status": "ready_for_pickup" }
  ```
- **Validation:** `id` positive whole number (`field: id`); `status` one of the 8 statuses
  (`field: status`); no other fields.
- **Rules:** only the "button" moves (`nextStatuses` in GET `/api/orders/:id`):
  | From | Allowed `status` |
  |---|---|
  | received | diagnosing, cancelled* |
  | diagnosing | returned_unrepaired, cancelled* |
  | in_repair | ready_for_pickup |
  | ready_for_pickup | collected (sets `collectedAt`) |
  \* admin only. `diagnosing → awaiting_approval` happens only by creating a quote;
  `awaiting_approval → in_repair / returned_unrepaired` only by the customer in the portal.
- **Success 200:** the full order detail (same as GET `/api/orders/:id`) plus `"eventPublished": true`.
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | bad id / status value / unknown field (`field`) |
  | 400 | `INVALID_TRANSITION` | move not allowed — "An order can't move from "received" to "collected"."; for the two non-button moves: "Create a quote to send the order for approval." / "The customer approves or rejects the quote in the tracking portal." |
  | 401 | `UNAUTHORIZED` | no / invalid / expired token |
  | 403 | `FORBIDDEN` | technician not assigned to the order, or technician cancelling |
  | 404 | `NOT_FOUND` | "Order not found." |
  | 415 | `UNSUPPORTED_MEDIA_TYPE` | body not JSON |

---

### POST /api/orders/:id/quote
- **Who:** the assigned technician, or an admin.
- **Request:** `Content-Type: application/json`
  ```json
  { "diagnosis": "Controller port replaced and console cleaned", "partsCost": 200, "labourHours": 1.5 }
  ```
- **Validation:** `diagnosis` text 5–1000; `partsCost` ≥ 0, max 2 decimals; `labourHours` 0–100,
  max 2 decimals; no other fields (a client can't send its own `total`).
- **Calculation (server only):**
  `labourCost = labourHours × 150` (**0 for warranty orders**), `subtotal = partsCost + labourCost`,
  `tax = 14% of subtotal`, `total = subtotal + tax`, `exceedsEstimate = total > initialEstimate`.
  Calculated in piastres (no floating-point errors). Rate and VAT can be changed with
  `LABOUR_RATE` / `VAT_RATE` in the configuration.
- **Rules:** only while the order is `diagnosing` and has no quote. In ONE transaction: insert the
  quote (`decision: pending`) and move the order `diagnosing → awaiting_approval`
  (+ `status_history`). Then publish the event → send-notification emails "Your quote is ready".
- **Success 201:** the full order detail (status `awaiting_approval`, `quote` filled in,
  `nextStatuses: []`) plus `"eventPublished": true`. Example quote: parts 200 + 1.5 h × 150 = 425,
  VAT 59.50, **total 484.50**, `exceedsBy: 134.50` (estimate 350).
- **Errors:**
  | Status | Code | When |
  |---|---|---|
  | 400 | `VALIDATION_ERROR` | bad id / diagnosis / partsCost / labourHours / unknown field (`field`) |
  | 401 | `UNAUTHORIZED` | no / invalid token |
  | 403 | `FORBIDDEN` | technician not assigned to the order |
  | 404 | `NOT_FOUND` | "Order not found." |
  | 409 | `QUOTE_NOT_ALLOWED` | order is not `diagnosing` |
  | 409 | `QUOTE_EXISTS` | order already has a quote (also guaranteed by the unique `quotes.order_id`) |
  | 415 | `UNSUPPORTED_MEDIA_TYPE` | body not JSON |

**Postman:** `docs/postman/orders-service.postman_collection.json` covers endpoints 1–6 (35 requests).
