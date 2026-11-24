# Local AWS infrastructure (Floci) — Team 02

Owner: Engy Oraby (Service 2). These scripts create every AWS resource our services use on
**Floci**, a local AWS emulator running in Docker at `http://localhost:4566`.

## Before you start
- Docker Desktop running, **AWS CLI v2** installed (see the Lab 7 installation guide), Node 20+.
- `.env` filled in (copy `.env.example`). For local runs use these test values:
  - `TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA` (Cloudflare's public **test** secret)
  - `SES_FROM_EMAIL=notifications@repairshop.local`
  - `SNS_TOPIC_ARN=arn:aws:sns:us-east-1:000000000000:order-events`
  - `NOTIFICATION_QUEUE_URL=http://localhost:4566/000000000000/notification-queue`

## Run it (Git Bash, from the repo root)
```bash
docker compose up -d            # start Floci (container: repair-shop-floci)
source infra/_lib.sh            # loads the `awsl` helper = aws --endpoint-url=http://localhost:4566
bash infra/setup-all.sh         # creates everything (safe to run again)
bash infra/check.sh             # PASS/FAIL for every resource — must be all PASS
```
- Dashboard: http://localhost:4566/_floci/ui
- Data persists in `floci-data/` (git-ignored) across `docker compose down` / `up -d`.
- Stop Floci: `docker compose down`.
- Try it: `awsl s3 ls`, `awsl sqs list-queues`, `awsl dynamodb list-tables`.

## What each script creates
| Script | Creates | Used by |
|---|---|---|
| `_lib.sh` | `awsl` helper, dummy `test` credentials, `env_value KEY` (reads `.env`). **Source it** — it has no `set -e`, so it can't close your terminal. | all scripts |
| `01-s3.sh` | S3 bucket `device-photos` | orders-service (device photos) |
| `02-dynamodb.sh` | `technician-stats` (key `technician_id`, **Number**), `rate-limits` (key `key`, String, TTL on `expires_at`). An old String-key `technician-stats` is recreated automatically if it is empty. | stats-calculator / technicians-service; portal-service rate limiting |
| `03-sns-sqs.sh` | SNS topic `order-events` → SQS `notification-queue` (subscription + queue policy allowing only that topic) → after **3** failed receives → `notification-dlq` | orders-service + portal-service publish; send-notification consumes |
| `04-secrets.sh` | Secret `repair-shop/config` from `.env` (11 keys: `DATABASE_URL, JWT_SECRET, TURNSTILE_SECRET_KEY, SES_FROM_EMAIL, SNS_TOPIC_ARN, NOTIFICATION_QUEUE_URL, ALLOWED_ORIGINS, PHOTOS_BUCKET, STATS_TABLE, RATE_LIMIT_TABLE, AWS_REGION`). Values are never printed; passed to the CLI as a temporary `file://` that is deleted afterwards. | every Lambda, read once at start-up |
| `05-ses.sh` | Verified SES sender identity = `SES_FROM_EMAIL` | send-notification, pickup-reminders |
| `setup-all.sh` | Runs 01 → 05 in order (04 needs the topic and queue from 03). | |
| `check.sh` | 13 PASS/FAIL checks incl. key type N, TTL, redrive (DLQ, 3), subscription, queue policy, secret key **names**, SES status `Success`. | |

## Notes for service code
- **Raw message delivery is OFF.** Each SQS message body is SNS's JSON wrapper and our event
  is a *string* inside it. In `send-notification`:
  ```js
  const event = JSON.parse(JSON.parse(record.body).Message); // { type, orderId, newStatus, ... }
  ```
- **Reaching Floci from INSIDE a Lambda:** `localhost:4566` does **not** work there (it is the
  Lambda's own container). Floci sets `AWS_ENDPOINT_URL=http://localhost.floci.io:4566` in every
  Lambda automatically (tested: that address answers; `host.docker.internal:4566` and
  `repair-shop-floci:4566` also work). So in code:
  ```js
  const client = new S3Client({ endpoint: process.env.AWS_ENDPOINT_URL, forcePathStyle: true });
  ```
  Don't override `AWS_ENDPOINT_URL` with `localhost` in the Lambda's settings. Locally (Express on
  your laptop) `.env` gives `http://localhost:4566`, so the same code works in both places.
- **SQS queue URL inside a Lambda:** the secret's `NOTIFICATION_QUEUE_URL` contains `localhost`.
  Create the SQS client with `useQueueUrlAsEndpoint: false` so requests go to `AWS_ENDPOINT_URL`
  instead of the host in the queue URL.
- `technician-stats.technician_id` is a **Number** — write `{ technician_id: { N: String(id) } }`
  (or use the DynamoDB DocumentClient with a JS number).

## TODO (Phase 4)
- [ ] **IAM:** one least-privilege role per Lambda, each allowed only what it uses:
  - `orders-service` — S3 `device-photos` (Put/Get), SNS publish `order-events`, read secret `repair-shop/config`, CloudWatch Logs
  - `portal-service` — DynamoDB `rate-limits` (UpdateItem), SQS send `notification-queue` (re-queue), SNS publish, read secret, Logs
  - `technicians-service` — DynamoDB `technician-stats` (GetItem/Scan), invoke `stats-calculator` (recalculate), read secret, Logs
  - `send-notification` — SQS receive/delete `notification-queue`, SES SendEmail, read secret, Logs
  - `pickup-reminders` — SNS publish (or SES SendEmail), read secret, Logs
  - `stats-calculator` — DynamoDB `technician-stats` (PutItem), read secret, Logs
- [ ] **EventBridge Scheduler:** `pickup-reminders` daily **09:00**; `stats-calculator` nightly **01:00**.
- [ ] **EventBridge audit rule** → CloudWatch Logs log group for important order events.
- [ ] **Event source mapping:** SQS `notification-queue` → Lambda `send-notification`
  (the DLQ catches messages after 3 failed attempts).
- [ ] Lambda deployment scripts (zip + `create-function` / `update-function-code`) and API Gateway routes.
