# Build notes — Engy Oraby (Service 2 + shared infrastructure)

Running log of what I built, why, and the problems I solved. Used for my Individual
Contribution Statement and oral discussion.

---

## 2026-11-24 — Local AWS infrastructure on Floci (PR #4, `docker-compose.yml` + `infra/`)

**What:** everything our services need from AWS, created on **Floci** (a local AWS emulator in
Docker on `http://localhost:4566`) by small, re-runnable Bash scripts.

| File | What it does |
|---|---|
| `docker-compose.yml` | Starts Floci on `127.0.0.1:4566` (only this computer can reach it), stores data in `floci-data/` (git-ignored) so resources survive a restart, restarts automatically. |
| `infra/_lib.sh` | Shared helper, *sourced*: dummy `test` credentials, region `us-east-1`, the `awsl` command (= `aws --endpoint-url=http://localhost:4566`), `env_value KEY` to read `.env`. |
| `01-s3.sh` | Bucket `device-photos` (device photos, Service 1). |
| `02-dynamodb.sh` | `technician-stats` (key `technician_id`, Number) and `rate-limits` (key `key`, TTL on `expires_at`, so old counters delete themselves). |
| `03-sns-sqs.sh` | Topic `order-events` → queue `notification-queue` → after 3 failed receives → `notification-dlq`. Queue policy lets only our topic send. |
| `04-secrets.sh` | Secret `repair-shop/config` built from `.env` (11 keys) — what every Lambda reads at start-up. |
| `05-ses.sh` | Verifies the sender address `SES_FROM_EMAIL`. |
| `setup-all.sh` | Runs 01 → 05 in order (04 needs the topic and queue from 03). |
| `check.sh` | 13 PASS/FAIL checks; exit code 0 only if everything is right. |
| `infra/README.md` | How to run it, what each script creates, notes for service code, Phase 4 TODO list. |

**Decisions**
- **Idempotent scripts:** every script checks before creating ("already exists"), so running
  `setup-all.sh` twice gives no errors and no duplicates — important because teammates re-run it.
- **Port bound to `127.0.0.1`:** nobody else on the Wi-Fi can reach the emulator.
- **Persistent storage** (`floci-data/`): resources survive `docker compose down` / `up -d`.
- **Secrets from `.env`, never hard-coded and never printed:** the secret JSON is written to a
  private temporary file and given to the AWS CLI as `file://…`, then deleted.
- **DLQ with `maxReceiveCount` 3:** a notification that fails 3 times moves to the DLQ instead
  of retrying forever; the admin can retry it later.
- **Raw message delivery OFF** (SNS default): the SQS body is SNS's wrapper, so
  `send-notification` reads `JSON.parse(JSON.parse(record.body).Message)`.

---

## 2026-11-24 — Review fixes (branch `fix/infra-review`)

Shahd reviewed PR #4 by running everything end to end. Problems found and how they were fixed:

| # | Problem (what went wrong) | Fix |
|---|---|---|
| 1 | **Lambdas could not run.** Floci runs each Lambda in its own Docker container, but Floci itself had no access to Docker. A test Lambda failed with "Docker is not reachable". | Mounted the Docker socket: `- /var/run/docker.sock:/var/run/docker.sock` in `docker-compose.yml`. |
| 2 | Image `:latest` could change without warning; container name `floci` clashed with a container left over from the labs. | Pinned `floci/floci:2.5.0`; renamed to `repair-shop-floci`. |
| 3 | `_lib.sh` turned on `set -euo pipefail` in the user's own terminal when sourced (any failed command would close Git Bash), and only looked for the AWS CLI in one folder. | Removed it from `_lib.sh` (the numbered scripts still use it); look in both Windows install folders; if missing, print "AWS CLI v2 is not installed — see the Lab 7 installation guide" and `return` (never `exit`). |
| 4 | `check.sh` showed PASS for SES even for an address that was never verified, and checked only that things existed, not their settings. | SES must be `Success` for `SES_FROM_EMAIL` from `.env`. New checks: key type N, TTL, redrive (DLQ, 3), subscription, queue policy, all 11 secret key names (values never printed). Now 13 checks. |
| 5 | Setup stopped on a fresh `.env` with an unclear message; the secret was passed on the command line; services were missing `NOTIFICATION_QUEUE_URL` and `ALLOWED_ORIGINS`. | Clear message naming the empty key + the local test values; secret passed as a `file://` temp file, deleted afterwards; 2 keys added. |
| 6 | `technician-stats` key was a String, but our database ids are integers; TTL was re-enabled on every run (real AWS errors on the second call). | Key type **N**; an old String table is recreated automatically only if empty (otherwise the script explains how to fix it); TTL only enabled if not already. |
| 7 | No documentation and no plan for Phase 4. | `infra/README.md` with run steps, script table, notes for service code and a Phase 4 TODO list. |
| 8–11 | Blank line before `#!` (shebang ignored), scripts not executable in git, long JSON output, quotes in `SES_FROM_EMAIL` not removed, useless lines in `05-ses.sh`. | Shebang on line 1, `git update-index --chmod=+x`, short "created / already exists" lines, `env_value` strips quotes, lines removed. |

**Found while testing:** inside a Lambda container `localhost:4566` is the Lambda itself, not Floci.
Floci sets `AWS_ENDPOINT_URL=http://localhost.floci.io:4566` in every Lambda automatically — a
test Lambda reached Floci through it (also through `host.docker.internal:4566` and
`repair-shop-floci:4566`), while `localhost:4566` was refused. So service code uses
`process.env.AWS_ENDPOINT_URL`, and the SQS client needs `useQueueUrlAsEndpoint: false`
because the queue URL in the secret contains `localhost`. Written down in `infra/README.md`.

**Verification (Git Bash):** `docker compose up -d` → healthy, dashboard 200 →
`setup-all.sh` → `check.sh` **13/13 PASS** → second `setup-all.sh`: only "already exists", no
duplicates, still 13/13 → a message published to `order-events` arrived in
`notification-queue` (deleted afterwards) → a throwaway Node.js Lambda was created, invoked
(status 200, "hello from a Floci Lambda") and deleted → negative tests: an unverified SES
address and a missing `TURNSTILE_SECRET_KEY` now correctly FAIL / stop with a clear message →
`node --test`: all tests pass.
