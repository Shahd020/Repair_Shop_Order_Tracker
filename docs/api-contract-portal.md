
# Customer Portal & Notifications API Contract

## Base Routes

- Tracking: `/api/tracking`
- Notifications: `/api/notifications`

The service uses Express, CORS middleware, and JSON request bodies limited to 100 KB.

---

## 1. Get Tracking Information

### Endpoint

`GET /api/tracking/:code?phone=XXXX`

### Purpose

Retrieve tracking information for a repair order using its tracking code and the customer's last 4 phone digits.

### Request

- `code`: tracking code in the URL.
- `phone`: customer's last 4 phone digits in the query string.
- `X-Turnstile-Token`: security verification token in the request header.

### Validation and Security

- Tracking code must be valid.
- Phone number must contain exactly 4 digits.
- Turnstile verification must succeed.
- Maximum of 5 requests per IP per route per minute.

### Success

`200 OK`

Returns the following information:

- `trackingCode`
- `status`
- `priority`
- `deviceType`
- `deviceModel`
- `createdAt`
- `dueAt`
- `timeline`
- `quote`
- `photos`

The quote may be null. Photo URLs are temporary URLs generated for accessing stored photos.

### Errors

- `400 VALIDATION_ERROR`: Invalid input.
- `403 FORBIDDEN`: Turnstile verification failed.
- `404 NOT_FOUND`: Order not found or tracking details do not match.
- `429 RATE_LIMITED`: Request limit exceeded.

---

## 2. Decide on a Repair Quote

### Endpoint

`PATCH /api/tracking/:code/quote`

### Purpose

Allow the customer to approve or reject a repair quote.

### Request Body

```json
{
  "phone": "1234",
  "decision": "approved"
}
```

- `phone`: customer's last 4 phone digits.
- `decision`: must be `approved` or `rejected`.

### Validation

- Phone must contain exactly 4 digits.
- Decision must be either `approved` or `rejected`.
- The order must be awaiting approval.
- The quote must still be pending.

### Success

`200 OK`

Returns:

- `message`
- `trackingCode`
- `status`
- `decision`

When the customer approves the quote, the order moves to `in_repair`.

When the customer rejects the quote, the order moves to `returned_unrepaired`.

### Errors

- `400 VALIDATION_ERROR`: Invalid phone number or decision.
- `404 NOT_FOUND`: Order not found.
- `409 NOT_AWAITING_APPROVAL`: Order is not awaiting approval.
- `409 QUOTE_NOT_PENDING`: Quote is no longer pending.

---

## 3. Submit a Customer Rating

### Endpoint

`POST /api/tracking/:code/rating`

### Purpose

Allow a customer to rate a repair after collecting their device.

### Request Body

```json
{
  "phone": "1234",
  "score": 5,
  "comment": "Great service"
}
```

- `phone`: customer's last 4 phone digits.
- `score`: integer from 1 to 5.
- `comment`: optional text comment.

### Validation

- Phone must contain exactly 4 digits.
- Score must be an integer between 1 and 5.
- Comment must be a string and must not exceed 500 characters.
- Rating is only allowed when the order is `collected`.
- Each order can receive only one rating.

### Success

`201 Created`

Returns a message and rating details:

- `id`
- `score`
- `comment`
- `createdAt`

### Errors

- `400 VALIDATION_ERROR`: Invalid phone, score, or comment.
- `404 NOT_FOUND`: Order not found.
- `409 NOT_COLLECTED`: Order has not been collected.
- `409 ALREADY_RATED`: Order already has a rating.

---

## 4. List Notifications

### Endpoint

`GET /api/notifications`

### Purpose

Retrieve notifications stored in the system.

### Authorization

Requires authentication and the `admin` role.

### Query Parameters

Optional `status` parameter:

- `queued`
- `sent`
- `failed`

### Success

`200 OK`

Returns a JSON object containing a `notifications` array.

Each notification contains:

- `id`
- `orderId`
- `trackingCode`
- `type`
- `recipientEmail`
- `status`
- `attempts`
- `lastError`
- `sentAt`
- `createdAt`

Notifications are returned newest first.

### Errors

- `400 VALIDATION_ERROR`: Invalid status or duplicate status query.
- `401 UNAUTHORIZED`: Missing or invalid authentication.
- `403 FORBIDDEN`: User does not have the admin role.

---

## 5. Retry a Failed Notification

### Endpoint

`POST /api/notifications/:id/attempts`

### Purpose

Retry sending a failed notification by placing it back into the notification queue.

### Authorization

Requires authentication and the `admin` role.

### Validation

- ID must be a positive integer.
- Notification must exist.
- Notification must have a `failed` status.

### Success

`200 OK`

The notification is queued again.

Returns a message and notification details.

### Errors

- `400 VALIDATION_ERROR`: Invalid notification ID.
- `401 UNAUTHORIZED`: Missing or invalid authentication.
- `403 FORBIDDEN`: User does not have the admin role.
- `404 NOT_FOUND`: Notification does not exist.
- `409 NOT_FAILED`: Notification is not in the failed status.

---

## 6. Shared Error Format

All API errors follow this format:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Error message"
  }
}
```

The optional `field` property may be included for input-specific validation errors.

### Shared Error Codes

| HTTP Status | Error Code |
|---|---|
| 400 | `VALIDATION_ERROR` |
| 400 | `INVALID_JSON` |
| 400 | `INVALID_TRANSITION` |
| 401 | `UNAUTHORIZED` |
| 403 | `FORBIDDEN` |
| 404 | `NOT_FOUND` |
| 409 | `CONFLICT` or service-specific conflict code |
| 415 | `UNSUPPORTED_MEDIA_TYPE` |
| 429 | `RATE_LIMITED` |
| 500 | `INTERNAL_ERROR` |

Unexpected server errors return a generic message. Stack traces are logged on the server and are not exposed to clients.

---

## 7. End-to-End Notification Flow

When an order status change triggers a notification:

1. An order status change publishes an event to SNS.
2. SNS forwards the event to SQS.
3. The `send-notification` Lambda processes the queued message.
4. SES sends the email notification.

The expected pickup email is:

**Your device is ready for pickup**

The email can be verified using the Floci SES Mailbox.

Failed messages are retried 3 times and then moved to the Dead Letter Queue (DLQ).

---

## 8. Global Middleware

The portal service applies:

- CORS middleware.
- JSON body parsing with a 100 KB limit.
- Tracking routes mounted at `/api/tracking`.
- Notification routes mounted at `/api/notifications`.
- A shared 404 handler for unknown routes.
- A shared error handler for API errors.
