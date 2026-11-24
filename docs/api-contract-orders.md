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
    "summary": { "total": 15, "open": 11, "overdue": 2 }
  }
  ```
  `summary` always counts **all** orders (not just the filtered ones) — for the top bar
  "11 open · 2 overdue" and the sidebar count.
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
