
# Customer Portal & Notifications Test Plan

## 1. Quote Decision Tests

| Test | Expected Result | Actual Result |
|---|---|---|
| Submit quote decision with invalid phone | 400 VALIDATION_ERROR | Pending test execution |
| Submit quote decision with incorrect phone | 404 NOT_FOUND | Pending test execution |
| Decide on quote when order is not awaiting approval | 409 NOT_AWAITING_APPROVAL | Pending test execution |
| Approve a pending quote | 200 OK and order moves to in_repair | Pending test execution |
| Reject a pending quote | 200 OK and order moves to returned_unrepaired | Pending test execution |

## 2. Rating Tests

| Test | Expected Result | Actual Result |
|---|---|---|
| Submit rating with score 7 | 400 VALIDATION_ERROR | Pending test execution |
| Submit non-text comment | 400 VALIDATION_ERROR | Pending test execution |
| Submit rating using incorrect phone | 404 NOT_FOUND | Pending test execution |
| Rate an order that has not been collected | 409 NOT_COLLECTED | Pending test execution |
| Submit a second rating for the same order | 409 ALREADY_RATED | Pending test execution |
| Submit a valid rating | 201 CREATED | Pending test execution |

## 3. Notification Listing Tests

| Test | Expected Result | Actual Result |
|---|---|---|
| Admin retrieves all notifications | 200 OK and notifications returned newest first | Pending test execution |
| Admin filters notifications by sent status | 200 OK | Pending test execution |
| Filter using an unknown status | 400 VALIDATION_ERROR | Pending test execution |
| Send duplicate status query parameters | 400 VALIDATION_ERROR | Pending test execution |
| Technician accesses notification list | 403 FORBIDDEN | Pending test execution |
| Access without authentication | 401 UNAUTHORIZED | Pending test execution |

## 4. Notification Retry Tests

| Test | Expected Result | Actual Result |
|---|---|---|
| Retry using a non-numeric ID | 400 VALIDATION_ERROR | Pending test execution |
| Retry using a notification ID that does not exist | 404 NOT_FOUND | Pending test execution |
| Retry a notification that was already sent | 409 NOT_FAILED | Pending test execution |
| Technician attempts notification retry | 403 FORBIDDEN | Pending test execution |
| Retry without authentication | 401 UNAUTHORIZED | Pending test execution |
| Retry an actual failed notification | 200 OK if notification is failed; otherwise 409 NOT_FAILED | Pending test execution |

## 5. End-to-End Notification Test

### Workflow

1. Change an order status to trigger a notification.
2. The event is published to SNS.
3. SNS forwards the event to SQS.
4. The send-notification Lambda processes the message.
5. SES sends the email.

### Verification

- Check the Floci SES Mailbox.
- Verify that the email titled **Your device is ready for pickup** is received.
- Verify the notification workflow from the status change through email delivery.

### Failure Handling

- Failed messages are retried 3 times.
- Messages that continue failing are moved to the Dead Letter Queue (DLQ).

### Actual Result

Pending verification.
