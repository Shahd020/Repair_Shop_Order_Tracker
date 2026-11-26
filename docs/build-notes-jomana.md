# Build Notes â€” Jomana Hany

**Project:** Repair Shop Order Tracker
**Team:** Team 02
**Service:** Service 3 â€” Technician Assignment & Workload
**Owner:** Jomana Hany

## 1. Overview

I was responsible for implementing Service 3: Technician Assignment & Workload.

The purpose of this service is to manage technician profiles, monitor technician workloads, recommend suitable technicians for repair orders, handle technician assignments, manage technician availability, and retrieve technician performance information.

The implementation uses Node.js, Express, PostgreSQL, and DynamoDB.

## 2. Technologies and tools

| Technology | Purpose |
|---|---|
| Node.js | Backend runtime |
| Express.js | REST API routing |
| PostgreSQL (Neon) | Technician profiles and repair-order assignments |
| DynamoDB | Technician performance statistics |
| AWS SDK | DynamoDB communication |
| JWT | Authentication |
| Postman | API testing |
| HTML, CSS, JavaScript | Frontend implementation |
| VS Code | Development environment |
| Git and GitHub | Version control and team collaboration |

## 3. Backend implementation

The backend follows the project's existing structure:

```text
services/technicians-service/
â”œâ”€â”€ routes/
â”‚   â”œâ”€â”€ technicians.routes.js
â”‚   â””â”€â”€ assignments.routes.js
â”œâ”€â”€ controllers/
â”‚   â”œâ”€â”€ technicians.controller.js
â”‚   â”œâ”€â”€ assignments.controller.js
â”‚   â””â”€â”€ performance.controller.js
â”œâ”€â”€ services/
â”‚   â”œâ”€â”€ technicians.service.js
â”‚   â”œâ”€â”€ assignments.service.js
â”‚   â””â”€â”€ performance.service.js
â””â”€â”€ config/
    â””â”€â”€ dynamodb.js
```

### 3.1 Technician management

Implemented functionality:

- Create a technician account and technician profile.
- Validate technician information.
- Hash the technician password before storing it.
- Prevent duplicate email registration.
- Retrieve all technicians.
- Calculate active jobs for each technician.
- Update technician availability.

Technician specializations supported:

- Phone
- Laptop
- Tablet
- Console

The maximum active-job limit is validated between 1 and 10.

### 3.2 Technician assignment

Implemented functionality:

- Retrieve a suitable technician suggestion for an unassigned repair order.
- Match technician specialization with the repair-order device type.
- Check technician availability.
- Check remaining workload capacity.
- Recommend the eligible technician with the lowest active workload.
- Assign a technician to a repair order.
- Prevent duplicate assignments.
- Prevent assignments to closed orders.

The assignment process uses PostgreSQL transactions and row-level locks to protect against concurrent assignment changes.

### 3.3 Technician availability

Implemented functionality:

- Mark a technician as available.
- Mark a technician as unavailable.
- Find the technician's active repair orders.
- Attempt to reassign active orders to other eligible technicians.
- Leave orders unassigned when no eligible replacement has sufficient capacity.
- Return details of reassigned and unassigned orders.

The availability update and related reassignment operations run within a database transaction.

### 3.4 Technician jobs

Implemented functionality:

- Retrieve active repair orders assigned to a technician.
- Include order details such as tracking code, device type, priority, status, and due date.
- Identify overdue orders.
- Display overdue jobs first.
- Sort remaining jobs by priority and due date.
- Restrict technicians to viewing their own jobs.

### 3.5 Technician performance

Implemented API functionality:

- Retrieve performance information for all technicians.
- Retrieve individual technician performance.
- Retrieve technician profiles from PostgreSQL.
- Retrieve stored performance records from DynamoDB.
- Return `stats: null` when no performance record exists.

The DynamoDB table used by this service is:

```text
technician-stats
```

The DynamoDB configuration is maintained in:

```text
services/technicians-service/config/dynamodb.js
```

## 4. Implemented API endpoints

| Method | Endpoint | Functionality |
|---|---|---|
| POST | `/api/technicians` | Create technician |
| GET | `/api/technicians` | Retrieve all technicians |
| GET | `/api/assignments/suggestion` | Suggest a suitable technician |
| PUT | `/api/assignments/:orderId` | Assign technician to repair order |
| PATCH | `/api/technicians/:id/availability` | Update technician availability |
| GET | `/api/technicians/:id/jobs` | Retrieve technician jobs |
| GET | `/api/technicians/performance` | Retrieve all technician performance records |
| GET | `/api/technicians/:id/performance` | Retrieve individual technician performance |

## 5. Frontend implementation

The following frontend files were created:

### 5.1 Admin Technicians Page

Files:

```text
frontend/admin/technicians.html
frontend/js/admin-technicians.js
frontend/css/pages-technicians.css
```

Implemented functionality:

- Display the technician list.
- Display total technician count.
- Display available and unavailable technician counts.
- Display active jobs and maximum active jobs.
- Display technician availability status.

The add-technician action is currently a placeholder and requires completion.

### 5.2 Admin Performance Page

Files:

```text
frontend/admin/performance.html
frontend/js/admin-performance.js
frontend/css/pages-performance.css
```

Implemented functionality:

- Retrieve technician performance information.
- Display performance records returned by the API.
- Handle technicians whose statistics have not yet been calculated.

The performance recalculation action is not yet implemented.

## 6. Testing completed

The following backend tests were performed during development:

| Test | Actual result |
|---|---|
| Create a technician | Successful |
| Create a technician using an existing email | Correctly returned 409 Conflict |
| Retrieve all technicians | Successful |
| Request a suggestion for an order with no eligible technician | Correctly returned 409 |
| Request a suggestion for an eligible repair order | Successful |
| Assign an eligible technician to a repair order | Successful |
| Verify the assigned technician in PostgreSQL | Successful |
| Backend JavaScript syntax check | Passed |

The technician-list response was also checked to verify that active-job counts were being returned.

**Note:** These are the tests completed during development. They do not represent a completed test of every endpoint or scenario.

## 7. Current implementation status

### Completed

- [x] Technician creation API
- [x] Technician listing API
- [x] Technician suggestion logic
- [x] Technician assignment API
- [x] Technician availability update logic
- [x] Technician job retrieval API
- [x] All-technician performance retrieval API
- [x] Individual performance retrieval API
- [x] Admin technicians frontend page
- [x] Admin performance frontend page
- [x] API contract draft
- [x] Test plan draft

### Pending

- [ ] Complete the add-technician frontend form.
- [ ] Complete the performance recalculation functionality.
- [ ] Implement the Stats Calculator worker.
- [ ] Verify the DynamoDB performance statistics structure.
- [ ] Implement the technician My Jobs frontend page.
- [ ] Add admin-role authorization to the technician suggestion endpoint.
- [ ] Complete API testing for all endpoints.
- [ ] Complete frontend testing.
- [ ] Test concurrency and transaction scenarios.
- [ ] Complete integration and deployment testing.
- [ ] Update documentation after final implementation and testing.

## 8. Known implementation notes

1. The technician suggestion endpoint currently requires authentication but does not yet enforce admin-only access.
2. The performance recalculation endpoint is not yet implemented.
3. The Stats Calculator worker has not yet been implemented.
4. Performance statistics may be returned as `null` until calculation records are available.
5. The frontend add-technician and performance recalculation actions still require implementation.

## 9. Final notes

Service 3 has its core backend technician management and assignment functionality implemented. The remaining work focuses on completing the frontend interactions, implementing performance calculation, strengthening authorization, and finishing integration and testing.

**Document status:** Development notes â€” update this document as the remaining work is completed.
