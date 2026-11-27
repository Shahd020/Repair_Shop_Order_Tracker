# Test Plan â€” Service 3: Technician Assignment & Workload

**Owner:** Jomana Hany
**Service:** `technicians-service`
**Project:** Repair Shop Order Tracker

## 1. Testing objectives

Verify that the Technician Assignment & Workload service:

1. Creates technician accounts and profiles correctly.
2. Retrieves technician information and active workload.
3. Suggests suitable technicians based on specialization, availability, and capacity.
4. Assigns technicians to repair orders safely.
5. Updates technician availability and handles existing active orders.
6. Allows authorized users to view technician jobs.
7. Retrieves technician performance information from DynamoDB.
8. Enforces authentication, authorization, validation, and error handling.

## 2. Test environment

| Component | Configuration |
|---|---|
| Technicians service | `http://localhost:3003` |
| Frontend | `http://localhost:8080` |
| Database | Neon PostgreSQL |
| Performance storage | DynamoDB |
| DynamoDB local environment | Floci, port `4566` |
| Authentication | JWT Bearer token |
| API testing tool | Postman |

**Required services before testing:**
- PostgreSQL database is accessible.
- Technicians service is running.
- DynamoDB table `technician-stats` exists.
- Required dependencies and environment variables are configured.
- Valid admin and technician accounts exist.

## 3. Test data

Use existing seeded records where possible. Create separate test records when a test changes availability or assignment.

| Test data | Purpose |
|---|---|
| Admin account | Test administrator permissions |
| Technician account | Test technician permissions |
| Available phone technician | Test phone assignments |
| Available laptop technician | Test specialization matching |
| Unavailable technician | Test availability restrictions |
| Technician at maximum capacity | Test capacity restrictions |
| Unassigned open repair order | Test suggestion and assignment |
| Already-assigned repair order | Test duplicate assignment protection |
| Closed repair order | Test closed-order restrictions |
| Technician without performance record | Test missing DynamoDB statistics |

Use the actual IDs returned by your database or API. Do not assume the example IDs in this document exist.

## 4. API test cases

### 4.1 Create Technician â€” POST `/api/technicians`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-01 | Create a technician using valid information | `201 Created`; technician profile returned |
| TC-02 | Create another technician using an existing email | `409 Conflict` |
| TC-03 | Submit an invalid email | `400 Bad Request` |
| TC-04 | Submit a password shorter than 8 characters | `400 Bad Request` |
| TC-05 | Submit an unsupported specialization | `400 Bad Request` |
| TC-06 | Submit a maximum active-job value outside 1â€“10 | `400 Bad Request` |
| TC-07 | Submit a request without a required field | `400 Bad Request` |
| TC-08 | Send the request without an admin token | `401 Unauthorized` |
| TC-09 | Send the request using a technician token | `403 Forbidden` |
| TC-10 | Send a request with a non-JSON content type | `415 Unsupported Media Type` |

### 4.2 Get All Technicians â€” GET `/api/technicians`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-11 | Admin requests the technician list | `200 OK`; technician list returned |
| TC-12 | Verify active job counts | Each technician's active job count is correct |
| TC-13 | Request using a technician token | `403 Forbidden` |
| TC-14 | Request without a token | `401 Unauthorized` |

### 4.3 Get Technician Suggestion â€” GET `/api/assignments/suggestion?orderId=123`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-15 | Request a suggestion for an unassigned open order | `200 OK`; eligible technician suggested |
| TC-16 | Request a suggestion for an order with no matching specialization | `409 NO_TECHNICIAN_AVAILABLE` |
| TC-17 | Request a suggestion for an order already assigned | `409 ORDER_ALREADY_ASSIGNED` |
| TC-18 | Request a suggestion for a closed order | `409 ORDER_CLOSED` |
| TC-19 | Request a suggestion for a nonexistent order | `404 Not Found` |
| TC-20 | Omit the order ID | `400 Bad Request` |
| TC-21 | Request without authentication | `401 Unauthorized` |

**Authorization note:** The current route only uses `requireAuth`. An admin-role restriction is still required before this endpoint can be considered admin-only.

### 4.4 Assign Technician â€” PUT `/api/assignments/:orderId`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-22 | Assign an eligible technician to an open order | `200 OK`; assignment returned |
| TC-23 | Assign a technician with a different specialization | `409 TECHNICIAN_SPECIALIZATION_MISMATCH` |
| TC-24 | Assign an unavailable technician | `409 TECHNICIAN_UNAVAILABLE` |
| TC-25 | Assign a technician who has reached maximum capacity | `409 AT_CAPACITY` |
| TC-26 | Assign an already-assigned order | `409 ORDER_ALREADY_ASSIGNED` |
| TC-27 | Assign a closed order | `409 ORDER_CLOSED` |
| TC-28 | Use a nonexistent technician ID | `404 Not Found` |
| TC-29 | Use a nonexistent order ID | `404 Not Found` |
| TC-30 | Send an invalid technician ID | `400 Bad Request` |
| TC-31 | Request without an admin token | `401 Unauthorized` |
| TC-32 | Request using a technician token | `403 Forbidden` |

### 4.5 Update Technician Availability â€” PATCH `/api/technicians/:id/availability`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-33 | Set an available technician to unavailable | `200 OK`; availability updated |
| TC-34 | Set an unavailable technician to available | `200 OK`; availability updated |
| TC-35 | Make a technician unavailable when replacement technicians have capacity | Active orders are reassigned |
| TC-36 | Make a technician unavailable when no replacement is eligible | Orders are returned in `unassignedOrders` |
| TC-37 | Verify the reassigned order technician IDs | Each reassignment matches an eligible technician |
| TC-38 | Use a nonexistent technician ID | `404 Not Found` |
| TC-39 | Send a non-Boolean availability value | `400 Bad Request` |
| TC-40 | Request using a technician token | `403 Forbidden` |
| TC-41 | Request without authentication | `401 Unauthorized` |

### 4.6 Get Technician Jobs â€” GET `/api/technicians/:id/jobs`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-42 | Admin views a technician's jobs | `200 OK`; active jobs returned |
| TC-43 | Technician views their own jobs | `200 OK`; own jobs returned |
| TC-44 | Technician attempts to view another technician's jobs | `403 Forbidden` |
| TC-45 | Request jobs for a nonexistent technician | `404 Not Found` |
| TC-46 | Verify closed orders are excluded | Closed orders do not appear |
| TC-47 | Verify overdue jobs are listed first | Overdue jobs appear before other jobs |
| TC-48 | Verify priority ordering | High, Medium, then Low |
| TC-49 | Request without authentication | `401 Unauthorized` |

### 4.7 Get All Technician Performance â€” GET `/api/technicians/performance`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-50 | Admin requests all technician performance records | `200 OK`; performance list returned |
| TC-51 | Technician requests all performance records | `403 Forbidden` |
| TC-52 | Technician has no DynamoDB statistics record | Technician is returned with `stats: null` |
| TC-53 | Technician has a DynamoDB statistics record | Matching statistics are returned |
| TC-54 | Request without authentication | `401 Unauthorized` |

### 4.8 Get Individual Technician Performance â€” GET `/api/technicians/:id/performance`

| ID | Test scenario | Expected result |
|---|---|---|
| TC-55 | Admin views an existing technician's performance | `200 OK` |
| TC-56 | Technician views their own performance | `200 OK` |
| TC-57 | Technician attempts to view another technician's performance | `403 Forbidden` |
| TC-58 | Request performance for a nonexistent technician | `404 Not Found` |
| TC-59 | Request using an invalid technician ID | `400 Bad Request` |
| TC-60 | Request without authentication | `401 Unauthorized` |

## 5. Frontend test cases

| ID | Test scenario | Expected result |
|---|---|---|
| TC-61 | Open the admin technicians page | Technician list loads |
| TC-62 | Verify technician summary cards | Total, available, and unavailable counts are correct |
| TC-63 | Verify workload information | Active jobs and maximum jobs are displayed |
| TC-64 | Open the admin performance page | Performance list loads |
| TC-65 | Technician has no calculated performance | Page displays the missing-statistics state |
| TC-66 | Open the page without authentication | Access is denied or user is redirected |
| TC-67 | Open the page using an unauthorized role | Access is denied |

## 6. Concurrency and transaction tests

| ID | Test scenario | Expected result |
|---|---|---|
| TC-68 | Attempt to assign the same repair order concurrently | The order must not end up assigned twice |
| TC-69 | Attempt assignments that would exceed technician capacity | Capacity limit must not be exceeded |
| TC-70 | Update technician availability while processing active orders | Transaction maintains consistent assignment data |

These tests should be performed using controlled test records and checked against PostgreSQL after execution.

## 7. Performance worker tests â€” Pending

The Stats Calculator worker has not yet been implemented.

The following tests must be added after implementation:

| ID | Test scenario | Expected result |
|---|---|---|
| TC-71 | Calculate active jobs | Correct active-job count stored |
| TC-72 | Calculate average turnaround hours | Correct average for collected orders |
| TC-73 | Calculate on-time rate | Correct percentage based on due dates |
| TC-74 | Calculate average rating | Correct average from technician ratings |
| TC-75 | Calculate completed and rated orders | Correct counts stored |
| TC-76 | Store calculation timestamp | Valid calculation timestamp stored |
| TC-77 | Recalculate statistics | Existing record updated correctly |

## 8. Test execution record

Record the actual result after running each test.

| Test ID | Actual result | Status | Notes |
|---|---|---|---|
| TC-01 | | Not tested | |
| TC-02 | | Not tested | |
| TC-03 | | Not tested | |
| TC-11 | | Not tested | |
| TC-15 | | Not tested | |
| TC-22 | | Not tested | |
| TC-33 | | Not tested | |
| TC-42 | | Not tested | |
| TC-50 | | Not tested | |
| TC-55 | | Not tested | |

Add additional rows as testing progresses.

**Status options:** Pass / Fail / Blocked / Not tested.

## 9. Known limitations and pending work

1. ~~Restrict the assignment suggestion endpoint to admins.~~ Done 2026-11-27 (technician token → 403).
2. Implement the performance recalculation endpoint.
3. Implement and test the Stats Calculator worker.
4. Verify DynamoDB statistics fields against the final worker output.
5. Complete frontend testing for technician management and performance.
6. Run and record the full API test suite.

---

**Document status:** Test plan prepared from the current Service 3 implementation. Test cases are planned, not automatically passed. Record actual results only after executing each test.
