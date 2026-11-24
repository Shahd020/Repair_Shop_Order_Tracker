# Test plan — Service 2 (portal-service)
Owner: Engy Oraby

Test data comes from `database/seed.sql` (scenario list at the top of that file). Customer
phones are `0101000000N`, so the last 4 digits are `000N`. Turnstile test keys always pass
locally. Fill in **Result** and **Evidence** (screenshot file name) while testing.

## Postman tests

### GET /api/tracking/:code?phone= (header `X-Turnstile-Token`)
| # | Scenario | Input | Expected | Result | Evidence |
|---|---|---|---|---|---|
| P-01 | Valid lookup, awaiting approval | `RS-3MX8TQ`, phone `0003`, valid token | 200, `status: awaiting_approval`, `quote.total: 1710`, `exceedsEstimate: true` | | |
| P-02 | Valid lookup, collected, not rated | `RS-7K4Q9P`, `0001` | 200, `status: collected`, `canRate: true` | | |
| P-03 | Wrong phone digits | `RS-3MX8TQ`, `9999` | 404 `NOT_FOUND`, same message as P-04 | | |
| P-04 | Code doesn't exist | `RS-2222AA`, `0003` | 404 `NOT_FOUND`, same message as P-03 | | |
| P-05 | Bad code format | `REP-1003`, `0003` | 400 `VALIDATION_ERROR`, `field: code` | | |
| P-06 | Phone not 4 digits | `RS-3MX8TQ`, `12` | 400 `VALIDATION_ERROR`, `field: phone` | | |
| P-07 | Missing Turnstile token | no header | 403 `TURNSTILE_FAILED` | | |
| P-08 | Rate limit | same lookup 6 times within 1 minute | requests 1–5 answered, 6th = 429 `RATE_LIMITED` | | |
| P-09 | Rate limit resets | wait 60 s after P-08, try again | 200 | | |
| P-10 | Customer data hidden | P-01 response | no name, full phone or email in the body | | |

### PATCH /api/tracking/:code/quote
| # | Scenario | Input | Expected | Result | Evidence |
|---|---|---|---|---|---|
| P-11 | Approve | `RS-3MX8TQ` `{ "phone": "0003", "decision": "approved" }` | 200, `status: in_repair`; DB: quote approved, new `status_history` row (`changed_by` NULL); SNS event sent | | |
| P-12 | Decide twice | repeat P-11 | 409 `QUOTE_NOT_PENDING` | | |
| P-13 | Reject (after re-seed) | `RS-3MX8TQ` `{ "phone": "0003", "decision": "rejected" }` | 200, `status: returned_unrepaired` | | |
| P-14 | Not awaiting approval | `RS-P2VW6D` (in_repair), `0002`, approved | 409 `QUOTE_NOT_PENDING` | | |
| P-15 | Invalid decision | `"decision": "maybe"` | 400, `field: decision` | | |
| P-16 | Extra field | `{ ..., "status": "collected" }` | 400 `Unknown field "status"` | | |
| P-17 | Wrong phone | `9999` | 404 `NOT_FOUND` | | |

### POST /api/tracking/:code/rating
| # | Scenario | Input | Expected | Result | Evidence |
|---|---|---|---|---|---|
| P-18 | Rate a collected order | `RS-7K4Q9P` `{ "phone": "0001", "score": 5, "comment": "Great" }` | 201; DB row with the order's technician | | |
| P-19 | Rate twice | `RS-4ZC7MV` (already rated), `0002`, score 4 | 409 `ALREADY_RATED` | | |
| P-20 | Not collected yet | `RS-3MX8TQ`, `0003`, score 5 | 409 `NOT_COLLECTED` | | |
| P-21 | Score out of range | score `6`, then `0`, then `4.5` | 400, `field: score` | | |
| P-22 | Comment too long | 501 characters | 400, `field: comment` | | |

### GET /api/notifications · POST /api/notifications/:id/attempts (admin JWT)
| # | Scenario | Input | Expected | Result | Evidence |
|---|---|---|---|---|---|
| P-23 | List all | admin token | 200, 3 seeded notifications, newest first | | |
| P-24 | Filter failed | `?status=failed` | 200, only `RS-H8N3RW` (attempts 3, lastError set) | | |
| P-25 | Bad filter | `?status=done` | 400, `field: status` | | |
| P-26 | No token | — | 401 `UNAUTHORIZED` | | |
| P-27 | Technician token | `ahmed.phone@…` | 403 `FORBIDDEN` | | |
| P-28 | Retry failed | POST attempts on the failed one | 201 `status: queued`; message visible in `notification-queue` | | |
| P-29 | Retry non-failed | POST attempts on the sent one | 409 `NOT_FAILED` | | |
| P-30 | Unknown id | POST `/api/notifications/9999/attempts` | 404 | | |

## Frontend checks (customer portal, 375 px)
| # | Screen | Check | Result |
|---|---|---|---|
| F-01 | Lookup form | labels above inputs, inline error "Enter exactly 4 digits." on blur | |
| F-02 | Lookup form | Turnstile widget shows; button disabled while the request runs | |
| F-03 | Wrong code/phone | error banner with the backend message, never raw JSON | |
| F-04 | Status page | plain-words headline + stepper with the current step highlighted | |
| F-05 | Quote card | Approve / Reject with a confirm dialog that says what will happen | |
| F-06 | Rating | only shown when collected; success toast after sending | |
| F-07 | 429 | toast "Too many attempts…" | |
| F-08 | Admin notifications | status filter; failed rows show the error + Retry | |

## AWS / Floci checks
| # | Check | How | Expected | Result |
|---|---|---|---|---|
| A-01 | Infra ready | `bash infra/check.sh` | 13/13 PASS | |
| A-02 | Event reaches the queue | approve a quote (P-11), then `awsl sqs receive-message` on `notification-queue` | message with `newStatus: in_repair` | |
| A-03 | Email sent | status → `ready_for_pickup` | `notifications` row `sent`; email visible in Floci SES | |
| A-04 | DLQ after 3 failures | make sending fail (unverified sender) | row `failed`, `attempts 3`; message in `notification-dlq` | |
| A-05 | Rate-limit TTL | after P-08: `awsl dynamodb scan --table-name rate-limits` | item with `expires_at` ≈ now + 60 s | |
| A-06 | Pickup reminders | invoke `pickup-reminders` | `RS-H8N3RW` (4 days) → `pickup_reminder`; `RS-B7F4NQ` (8 days) → `pickup_reminder_final` + `possibly_abandoned = true`; running again sends nothing new | |
| A-07 | Logs | Lambda logs in CloudWatch | one line per request, no secrets or stack traces sent to clients | |
