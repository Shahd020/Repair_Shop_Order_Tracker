
# IAM Policies

This directory contains least-privilege IAM policies for the Repair Shop Order Tracker services and workers.

| Policy file | Purpose |
|---|---|
| `repair-shop-orders.json` | Allows Orders Service to publish SNS order events, read application configuration, and write CloudWatch logs. |
| `repair-shop-portal.json` | Allows Portal Service to read device photos, update rate limits, requeue notifications, publish SNS events, read configuration, and write logs. |
| `repair-shop-technicians.json` | Allows Technicians Service to read technician statistics, invoke the Stats Calculator Lambda, read configuration, and write logs. |
| `repair-shop-send-notification.json` | Allows the notification worker to consume SQS messages, send customer emails, read configuration, and write logs. |
| `repair-shop-stats-calculator.json` | Allows Stats Calculator to write technician statistics to DynamoDB, read configuration, and write logs. |
| `repair-shop-pickup-reminders.json` | Allows Pickup Reminders to publish SNS events, read configuration, and write logs. |

## Notes

- Policies use AWS region `us-east-1` and account ID `000000000000`, matching the project's local infrastructure configuration.
- The notification and pickup-reminder permissions describe the planned worker requirements; their implementations still need verification.
- The Lambda invocation permission in the technicians policy is intended for the future recalculation integration.
- The Orders Service policy currently does not grant S3 access because the inspected source code did not confirm an Orders Service S3 operation.
- Review resource ARNs before deploying to a real AWS account.
- These files define permissions only. They do not create IAM roles or attach policies automatically.
