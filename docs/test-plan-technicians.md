# Technicians Service — Test Plan

## 1. Scope

This test plan covers technician management, assignment suggestions, order assignments, technician availability, technician jobs, performance statistics, and asynchronous performance recalculation.

Test cases are based on `docs/postman/technicians-service.postman_collection.json`.

**Important:** Actual results must be filled from real Postman execution. Do not mark a test as passed until its response has been observed.

## 2. Postman Test Cases

| ID | Test scenario | Expected HTTP status | Actual result |
|---|---|---:|---|
| 0a | Admin login | 200 | PASS — 200 OK |
| 0b | Technician Karim login | 200 | PASS — 200 OK |
| 0c | Find test orders | 200 | PASS — 200 OK |
| 1a | List technicians as admin | 200 | PASS — 200 OK |
| 1b | List technicians as technician | 403 | PASS — 403 Forbidden |
| 1c | List technicians without token | 401 | PASS — 401 Unauthorized |
| 2a | Create technician with empty body | 400 | PASS — 400 Bad Request |
| 2b | Create technician with invalid specialization | 400 | Pending verification |
| 2c | Create technician with maxActiveJobs = 11 | 400 | Pending verification |
| 2d | Create technician with unexpected role field | 400 | Pending verification |
| 2e | Create technician with duplicate email | 409 | Pending verification |
| 2f | Create technician with non-JSON body | 415 | Pending verification |
| 2g | Create technician as technician | 403 | Pending verification |
| 2h | Create technician without token | 401 | Pending verification |
| 2i | Create console technician successfully | 201 | Pending verification |
| 3a | Suggest technician for unassigned phone order | 200 (or 409 if nobody has capacity) | Pending verification |
| 3b | Suggest for tablet order when tablet technician is unavailable | 409 | Pending verification |
| 3c | Suggest for already assigned order | 409 | Pending verification |
| 3d | Suggest for cancelled order | 409 | Pending verification |
| 3e | Suggest without orderId | 400 | Pending verification |
| 3f | Suggest with non-numeric orderId | 400 | Pending verification |
| 3g | Suggest for nonexistent order | 404 | Pending verification |
| 3h | Suggest as technician | 403 | Pending verification |
| 3i | Suggest without token | 401 | Pending verification |
| 4a | Assign with non-numeric technicianId | 400 | Pending verification |
| 4b | Assign with unexpected status field | 400 | Pending verification |
| 4c | Assign with non-numeric order ID | 400 | Pending verification |
| 4d | Assign with non-JSON body | 415 | Pending verification |
| 4e | Assign as technician | 403 | Pending verification |
| 4f | Assign without token | 401 | Pending verification |
| 4g | Assign to nonexistent order | 404 | Pending verification |
| 4h | Assign to nonexistent technician | 404 | Pending verification |
| 4i | Assign laptop technician to phone order | 409 | Pending verification |
| 4j | Assign unavailable technician | 409 | Pending verification |
| 4k | Assign technician already at capacity | 409 | Pending verification |
| 4l | Assign already assigned order | 409 | Pending verification |
| 4m | Assign cancelled order | 409 | Pending verification |
| 4n | Assign suggested technician | 200 (or 409 AT_CAPACITY if suggestion found nobody) | Pending verification |
| 5a | Set isAvailable to invalid value | 400 | Pending verification |
| 5b | Update availability with unexpected maxActiveJobs field | 400 | Pending verification |
| 5c | Update availability with non-JSON body | 415 | Pending verification |
| 5d | Update availability as technician | 403 | Pending verification |
| 5e | Update availability without token | 401 | Pending verification |
| 5f | Set nonexistent technician as available | 404 | Pending verification |
| 5g | Set nonexistent technician as unavailable | 404 | Pending verification |
| 5h | Set new technician as available | 200 | Pending verification |
| 5i | Set new technician as unavailable | 200 | Pending verification |
| 6a | Admin views Omar's jobs | 200 | Pending verification |
| 6b | Karim views his own jobs | 200 | Pending verification |
| 6c | Karim views Omar's jobs | 403 | Pending verification |
| 6d | View jobs for nonexistent technician | 404 | Pending verification |
| 6e | View jobs with non-numeric technician ID | 400 | Pending verification |
| 6f | View jobs without token | 401 | Pending verification |
| 7a | View all technician performance as admin | 200 | Pending verification |
| 7b | View all technician performance as technician | 403 | Pending verification |
| 7c | View all technician performance without token | 401 | Pending verification |
| 8a | Admin views Omar's performance | 200 | Pending verification |
| 8b | Karim views his own performance | 200 | Pending verification |
| 8c | Karim views Omar's performance | 403 | Pending verification |
| 8d | View performance for nonexistent technician | 404 | Pending verification |
| 8e | View performance with non-numeric technician ID | 400 | Pending verification |
| 9a | Recalculate performance as admin | 202 | PASS on deployed API — 202 Accepted; local run returned 503 |
| 9b | Recalculate performance as technician | 403 | Pending verification |
| 9c | Recalculate performance without token | 401 | Pending verification |

## 3. Asynchronous Performance Statistics Pipeline

The performance recalculation process is asynchronous:

1. An administrator sends a POST request to `/api/technicians/performance/recalculations`.
2. The API accepts the request and initiates an asynchronous Lambda invocation.
3. The `stats-calculator` Lambda processes technician performance statistics.
4. Calculated statistics are stored in the DynamoDB `technician-stats` table.
5. The Performance page retrieves and displays the calculated statistics.

The expected successful response to the administrator's recalculation request is **202 Accepted**. This confirms that the recalculation request was accepted; it does not mean that the calculation has already finished.

### Nightly recalculation

An EventBridge scheduled rule triggers the statistics calculation process nightly at 01:00.

## 4. Test Execution Notes

- The Postman collection was executed once locally using the agreed team testing window.
- The Runner reported **207 assertions: 204 passed and 3 failed**, with 0 skipped and 0 execution errors.
- The three failed assertions belonged to test 9a when executed locally. The local endpoint returned HTTP 503 because the Lambda recalculation function was not running locally.
- Test 9a was subsequently executed against the deployed API. It returned **202 Accepted**, with `status: "started"` and a valid ISO timestamp in `requestedAt`.
- The 202 response confirms that the recalculation request was accepted. It does not confirm that the asynchronous calculation has completed.
- Test cases that were not individually verified are marked as pending and must not be considered passed based solely on the collection's aggregate assertion count.
- No private tunnel URLs, credentials, tokens, or passwords are included in this document.

## 5. Overall Test Summary

| Metric | Result |
|---|---|
| Total Postman requests | 64 |
| Total automated assertions | 207 |
| Assertions passed in local Runner | 204 |
| Assertions failed in local Runner | 3 |
| Skipped assertions | 0 |
| Execution errors | 0 |
| Local recalculation result | 503 — expected local Lambda limitation |
| Deployed recalculation result | 202 Accepted |
| Execution date | 28 November 2026 |
| Tester | Jomana |

**Note:** The three local assertion failures relate to the asynchronous recalculation endpoint. The deployed endpoint was subsequently verified successfully with HTTP 202. The aggregate Runner results represent assertions, not the number of individual requests that passed.