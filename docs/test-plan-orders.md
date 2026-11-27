# Test plan — Service 1 (orders-service)
Owner: Shahd Moharam

**How to run:** import `docs/postman/orders-service.postman_collection.json` into Postman, set the
collection variable `password` (Current value) to the seed test password (ask the team privately),
start orders-service (`cd services/orders-service && npm run dev`) and Floci, then run the
collection **in order** (the IDs below = the request names). Every request has automatic checks,
so "Run collection" marks each one pass/fail by itself.
Base URL `http://localhost:3001`. "admin" = `{{token}}`, "Karim" = `{{techToken}}` (console technician).
After running, fill in **Actual / Pass-Fail / Evidence** (evidence = screenshot file name).

⚠ Changes seed data on the first run: **RS-P2VW6D** (5f) and **RS-W5G8DT** (6a). 2a creates one new
order per run. Re-seed (`reset.sql → schema.sql → seed.sql`) to make 5f and 6a pass again.

## Postman tests

### 1 — POST /api/auth/login
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 1a | Admin logs in | `{ email: admin@repairshop.test, password: {{password}} }` | 200, `token`, `user.role = admin`, `technicianId null` | | | |
| 1b | Technician logs in | Karim's email + `{{password}}` | 200, `role = technician`, `technicianId` is a number | | | |
| 1c | Wrong password | admin email + `wrong-password` | 401 `UNAUTHORIZED` "Email or password is incorrect." | | | |
| 1d | Email missing | `{ password: "x" }` | 400, `field: email` | | | |

### 2 — POST /api/orders (admin)
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 2a | Register order; serial collected recently | new customer, serial `sn-phone-001`, priority High | 201, code `RS-` + 6, `received`, **`isWarranty: true`**, serial `SN-PHONE-001`, `dueAt` = created + 2 days | | | |
| 2b | Technician tries to register | Karim token | 403 `FORBIDDEN` | | | |
| 2c | Negative estimate | `initialEstimate: -200` | 400, `field: initialEstimate` | | | |
| 2d | No token | no `Authorization` | 401 | | | |

### 3 — GET /api/orders
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 3a | List all | `/api/orders` | 200, `orders[]` + `summary {total, open, overdue}`, overdue orders first | | | |
| 3b | Overdue filter | `?overdue=true` | 200, every order `isOverdue: true` | | | |
| 3c | Search | `?search=mariam` | 200, only Mariam Adel's orders | | | |
| 3d | Technician may list | Karim, `?priority=High` | 200 | | | |
| 3e | Unknown status | `?status=fixed` | 400, `field: status` | | | |
| 3f | Misspelled filter | `?prioirty=High` | 400 `Unknown field "prioirty"` | | | |

### 4 — GET /api/orders/:id
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 4a | Order with history + quote | RS-3MX8TQ (`id_RS_3MX8TQ`) | 200, `statusHistory` newest first, `quote` with `labourCost`, `tax`, `total`, `exceedsBy`; `nextStatuses` | | | |
| 4b | New order from 2a | `{{newOrderId}}` | 200, `received`, `quote: null`, `nextStatuses: [diagnosing, cancelled]` | | | |
| 4c | Unknown order | `/api/orders/9999` | 404 "Order not found." | | | |
| 4d | Bad id | `/api/orders/abc` | 400, `field: id` | | | |

### 5 — PATCH /api/orders/:id/status
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 5a | Allowed move | new order, `{ status: diagnosing }` | 200, `diagnosing`, history row on top, `eventPublished: true` | | | |
| 5b | Skip a step | RS-K2X9PB (received) → `collected` | 400 `INVALID_TRANSITION` | | | |
| 5c | Legal move that needs a quote | RS-W5G8DT (diagnosing) → `awaiting_approval` | 400 `INVALID_TRANSITION` "Create a quote to send the order for approval." | | | |
| 5d | Not the assigned technician | Karim on RS-P2VW6D (Ahmed's) | 403 "You can only update orders assigned to you." | | | |
| 5e | Technician cancels | Karim on his RS-W5G8DT → `cancelled` | 403 "Only an admin can cancel an order." | | | |
| 5f | Allowed move (seed) | RS-P2VW6D in_repair → `ready_for_pickup` | 200, `nextStatuses: [collected]`; event in `notification-queue` | | | |
| 5g | Closed order | RS-T6B2KD (cancelled) → `received` | 400 `INVALID_TRANSITION` | | | |
| 5h | Unknown status value | `{ status: fixed }` | 400, `field: status` | | | |
| 5i | Unknown order | `/api/orders/9999/status` | 404 | | | |
| 5j | No token | no `Authorization` | 401 | | | |

### 6 — POST /api/orders/:id/quote
| ID | Scenario | Request | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| 6a | Assigned technician quotes | Karim, RS-W5G8DT, parts 200, 1.5 h | 201, `awaiting_approval`; labour 225, VAT 59.50, **total 484.50**, exceeds 350 by **134.50**; `eventPublished: true` | | | |
| 6b | Quote twice | repeat 6a | 409 | | | |
| 6c | Warranty order | admin, new order (diagnosing after 5a), parts 300, 2 h | 201, **labourRate 0, labourCost 0, total 342** (300 + 14%) | | | |
| 6d | Not the assigned technician | Karim on RS-9HJ3LC (Omar's) | 403 | | | |
| 6e | Wrong status | admin on RS-3MX8TQ (in_repair) | 409 `QUOTE_NOT_ALLOWED` | | | |
| 6f | Negative parts cost | `partsCost: -5` | 400, `field: partsCost` | | | |
| 6g | Client sends its own total | extra field `total` | 400 `Unknown field "total"` | | | |

## Automated tests (`node --env-file=.env --test`, repo root)
| ID | What | Expected | Actual | Pass/Fail |
|---|---|---|---|---|
| U-1 | Tracking codes, list filters (incl. SQL-injection attempt), transitions, quote maths (style-guide 1,396.50, warranty, no float errors), who-may-act rule | all pass | | |
| U-2 | Shared: errors, validate, statusRules (64 combinations), auth/roles, CORS, statusChange (incl. 2 live Neon tests, rolled back), events | all pass | | |

## AWS / Floci checks
| ID | Check | How | Expected | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|---|
| A-1 | Status change publishes an event | after 5f: `source infra/_lib.sh && awsl sqs receive-message --queue-url $NOTIFICATION_QUEUE_URL --visibility-timeout 0` | message whose `Message` holds `{"type":"ORDER_STATUS_CHANGED", … "toStatus":"ready_for_pickup"}` | | | |
| A-2 | Quote publishes an event | after 6a | event with `toStatus: awaiting_approval` | | | |

## Frontend checks
| ID | Screen | Check | Actual | Pass/Fail | Evidence |
|---|---|---|---|---|---|
| F-1 | Login (`http://localhost:5500`) | wrong password → red banner "Email or password is incorrect."; admin → `/admin/orders.html`, technician → `/technician/jobs.html` | | | |
