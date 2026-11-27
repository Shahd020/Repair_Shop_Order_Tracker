# API Contract â€” Service 3 (Technicians Service)

**Owner:** Jomana Hany
**Service:** Technician Assignment & Workload

## 1. Base paths

- `/api/technicians`
- `/api/assignments`

## 2. Authentication and authorization

All endpoints require:

```http
Authorization: Bearer <JWT>
```

No endpoints in this service are public.

| Role | Permissions |
|---|---|
| Admin | Create and list technicians, update availability, view all performance, view technician jobs, assign technicians |
| Technician | View their own jobs and individual performance |

**Note (2026-11-27):** the assignment suggestion route now requires the admin role, like the assignment itself.

## 3. Error response format

All errors use the shared error format:

```json
{
  "error": {
    "code": "ERROR_CODE",
    "message": "Description of the error",
    "field": "fieldName"
  }
}
```

The `field` property is optional and is used for validation errors relating to a specific input.

## 4. Endpoints

### 4.1 Create Technician

**POST `/api/technicians`**

- **Who:** Admin
- **Authentication:** Required
- **Content-Type:** `application/json`

**Request body:**

```json
{
  "name": "Test Technician",
  "email": "test.technician@example.com",
  "password": "ExamplePass123",
  "specialization": "phone",
  "maxActiveJobs": 3
}
```

**Validation:**
- `name`: required string, maximum 100 characters.
- `email`: valid email address.
- `password`: 8â€“128 characters.
- `specialization`: `phone`, `laptop`, `tablet`, or `console`.
- `maxActiveJobs`: integer between 1 and 10.
- Additional request properties are rejected.

**Success: 201 Created**

```json
{
  "technician": {
    "id": 9,
    "userId": 11,
    "name": "Test Technician",
    "email": "test.technician@example.com",
    "role": "technician",
    "specialization": "phone",
    "maxActiveJobs": 3,
    "isAvailable": true
  }
}
```

**Errors:**
- `400`: Invalid or missing input.
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `409 CONFLICT`: Email already exists.
- `415`: Request is not JSON.
- `500`: Unexpected server error.

The password is hashed before it is stored and is never returned in the response.

### 4.2 Get All Technicians

**GET `/api/technicians`**

- **Who:** Admin
- **Authentication:** Required
- **Request:** No body or query parameters.

**Success: 200 OK**

```json
{
  "technicians": [
    {
      "id": 1,
      "userId": 2,
      "name": "Ahmed Hassan",
      "email": "ahmed.phone@repairshop.test",
      "role": "technician",
      "specialization": "phone",
      "maxActiveJobs": 2,
      "isAvailable": true,
      "activeJobs": 2
    }
  ]
}
```

`activeJobs` counts assigned orders whose statuses are not in the shared `CLOSED_STATUSES` list.

**Errors:**
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `500`: Unexpected server error.

### 4.3 Get Technician Suggestion

**GET `/api/assignments/suggestion?orderId=123`**

- **Who:** Admin
- **Authentication:** Required.
- **Query parameter:** `orderId` â€” required positive ID.

**Request example:**

```http
GET /api/assignments/suggestion?orderId=123
```

**Success: 200 OK**

```json
{
  "suggestion": {
    "orderId": 123,
    "deviceType": "phone",
    "suggestedTechnician": {
      "id": 2,
      "userId": 3,
      "name": "Omar Ali",
      "specialization": "phone",
      "maxActiveJobs": 4,
      "isAvailable": true,
      "activeJobs": 1
    }
  }
}
```

**Business rules:**
- The repair order must exist.
- The order must not already be assigned.
- The order must not be closed.
- The technician's specialization must match the device type.
- The technician must be available.
- The technician must have remaining capacity.
- The technician with the fewest active jobs is suggested.

**Errors:**
- `400`: Missing or invalid order ID.
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `404`: Repair order not found.
- `409 ORDER_ALREADY_ASSIGNED`: Order already has a technician.
- `409 ORDER_CLOSED`: Repair order is closed.
- `409 NO_TECHNICIAN_AVAILABLE`: No eligible technician has capacity.
- `500`: Unexpected server error.

### 4.4 Assign Technician to Repair Order

**PUT `/api/assignments/:orderId`**

- **Who:** Admin
- **Authentication:** Required
- **Content-Type:** `application/json`

**Request body:**

```json
{
  "technicianId": 2
}
```

**Success: 200 OK**

```json
{
  "assignment": {
    "orderId": 123,
    "technicianId": 2,
    "deviceType": "phone",
    "status": "diagnosing",
    "activeJobsAfterAssignment": 2
  }
}
```

**Business rules:**
- Repair order and technician must exist.
- Order must not already be assigned.
- Order must not be closed.
- Technician specialization must match the order device type.
- Technician must be available.
- Technician must have remaining capacity.
- Database transaction and row locks protect the assignment from concurrent changes.

**Errors:**
- `400`: Invalid order ID or technician ID, or unexpected request property.
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `404`: Repair order or technician not found.
- `409 ORDER_ALREADY_ASSIGNED`: Order is already assigned.
- `409 ORDER_CLOSED`: Order is closed.
- `409 TECHNICIAN_SPECIALIZATION_MISMATCH`: Specialization does not match.
- `409 TECHNICIAN_UNAVAILABLE`: Technician is unavailable.
- `409 AT_CAPACITY`: Technician has reached the job limit.
- `415`: Request is not JSON.
- `500`: Unexpected server error.

### 4.5 Update Technician Availability

**PATCH `/api/technicians/:id/availability`**

- **Who:** Admin
- **Authentication:** Required
- **Content-Type:** `application/json`

**Request body:**

```json
{
  "isAvailable": false
}
```

**Success: 200 OK**

```json
{
  "result": {
    "technicianId": 1,
    "isAvailable": false,
    "reassignedOrders": [
      {
        "orderId": 123,
        "technicianId": 2
      }
    ],
    "unassignedOrders": [124]
  }
}
```

When making a technician available, both arrays are empty.

**Business rules:**
- Technician must exist.
- `isAvailable` must be a Boolean.
- When setting availability to false, the service attempts to reassign all active orders.
- Replacement technicians must be available, have matching specialization, and have sufficient capacity.
- Orders without an eligible replacement are left unassigned.
- Changes are performed in a database transaction.

**Errors:**
- `400`: Invalid technician ID or availability value.
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `404`: Technician not found.
- `415`: Request is not JSON.
- `500`: Unexpected server error.

### 4.6 Get Technician Jobs

**GET `/api/technicians/:id/jobs`**

- **Who:** Admin or the technician themselves.
- **Authentication:** Required.
- **Request:** No body.

**Success: 200 OK**

```json
{
  "result": {
    "technicianId": 2,
    "totalActiveJobs": 2,
    "jobs": [
      {
        "orderId": 123,
        "trackingCode": "RS-7K4Q9P",
        "customerId": 5,
        "deviceType": "phone",
        "deviceModel": "Example Model",
        "issueDescription": "Screen repair",
        "priority": "High",
        "status": "in_repair",
        "dueAt": "2026-11-28T12:00:00.000Z",
        "createdAt": "2026-11-25T12:00:00.000Z",
        "isOverdue": false
      }
    ]
  }
}
```

**Business rules:**
- Technician must exist.
- Technicians can only view their own jobs.
- Admins can view any technician's jobs.
- Closed orders are excluded.
- Overdue jobs appear first.
- Remaining jobs are ordered by priority: High, Medium, Low, then due date.

**Errors:**
- `400`: Invalid technician ID.
- `401`: Missing or invalid JWT.
- `403`: Technician attempts to view another technician's jobs.
- `404`: Technician not found.
- `500`: Unexpected server error.

### 4.7 Get All Technician Performance

**GET `/api/technicians/performance`**

- **Who:** Admin
- **Authentication:** Required.
- **Request:** No body.

**Success: 200 OK**

```json
{
  "performances": [
    {
      "id": 1,
      "userId": 2,
      "name": "Ahmed Hassan",
      "specialization": "phone",
      "maxActiveJobs": 2,
      "isAvailable": true,
      "stats": null
    }
  ]
}
```

`stats` contains the technician's stored DynamoDB statistics, or `null` if no statistics record exists.

The service retrieves technician profiles from PostgreSQL and performance records from the DynamoDB `technician-stats` table.

**Errors:**
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `500`: Unexpected server


### 4.8 Trigger Technician Performance Recalculation

**POST `/api/technicians/performance/recalculations`**

- **Who:** Admin only.
- **Authentication:** Required.
- **Request:** No body. An empty JSON object `{}` is also accepted. Any body containing fields is rejected with `400 Bad Request`.

The endpoint asynchronously invokes the `repair-shop-stats-calculator` Lambda function to recalculate technician performance statistics.

The Lambda function name is configured using the `STATS_FUNCTION_NAME` environment variable. Its default value is `repair-shop-stats-calculator`.

**Success: 202 Accepted**

```json
{
  "status": "started",
  "requestedAt": "2026-11-28T10:30:00.000Z"
}
```

`requestedAt` contains the ISO 8601 timestamp when the recalculation request was accepted.

**Errors:**
- `400`: Request body contains fields or is invalid.
- `401`: Missing or invalid JWT.
- `403`: User is not an admin.
- `503`: Stats recalculation service is unavailable or Lambda invocation failed.
