# Repair Shop Order Tracker - Team 02
Intro to Cloud Computing, BUE.

- Shahd Moharam: Service 1, repair order lifecycle and quotes
- Engy Oraby: Service 2, customer portal and notifications
- Jomana Hany: Service 3, technician assignment and workload

## Architecture
The frontend is plain HTML, CSS and JS. It calls three Express services that run as Lambdas behind
API Gateway on Floci (a local AWS emulator). Data lives in Neon Postgres, with S3, DynamoDB,
SNS/SQS, SES and EventBridge for photos, stats, events, emails and two scheduled jobs: the
nightly stats calculation (01:00) and daily pickup reminders (09:00, Africa/Cairo).
The architecture and ER diagrams are in `docs/design/`.

## Run it locally
Run the commands in Git Bash from the repo root.

### 1. Tools and `.env`
- Node.js 20+, Docker Desktop, AWS CLI v2 and Git Bash.
- Copy `.env.example` to `.env` and fill in `DATABASE_URL` and `JWT_SECRET` (ask the team; never
  commit `.env`). The other values in `.env.example` work as they are for local testing.

### 2. Install
```bash
(cd services/shared && npm install)
(cd services/orders-service && npm install)
(cd services/portal-service && npm install)
(cd services/technicians-service && npm install)
(cd workers/send-notification && npm install)
(cd workers/stats-calculator && npm install)
```
Run `npm install` in `services/shared` again whenever a pull changes it.

### 3. Local AWS (Floci)
```bash
docker compose up -d
source infra/_lib.sh
bash infra/setup-all.sh
bash infra/check.sh
```
- `docker compose up -d` starts Floci on http://localhost:4566 (container `repair-shop-floci`).
- `source infra/_lib.sh` loads the `awsl` helper (the AWS CLI pointed at Floci).
- `setup-all.sh` creates the bucket, tables, SNS/SQS/DLQ, secret and SES sender, deploys the
  Lambdas and sets up API Gateway. It is safe to run again. The pickup-reminders worker is
  skipped until `workers/pickup-reminders/index.js` exists.
- `check.sh` prints PASS or FAIL for each resource.

To redeploy one Lambda after a code change, run `bash infra/06-lambdas.sh --only repair-shop-orders`
(or another function name).

The Floci dashboard is at http://localhost:4566/_floci/ui. Stop Floci with `docker compose down`;
the data stays in `floci-data/`.

### 4. Start the services
Use one Git Bash window for each:

| Service | Port | Command |
|---|---|---|
| orders-service | 3001 | `cd services/orders-service && npm run dev` |
| portal-service | 3002 | `cd services/portal-service && npm run dev` |
| technicians-service | 3003 | `cd services/technicians-service && npm run dev` |
| frontend | 5500 | `npx http-server frontend -p 5500 -c-1` |

`npm run dev` restarts the service when you save a file. Floci listens on port 4566.

Open http://localhost:5500 for the staff sign-in and http://localhost:5500/track/ for the customer
portal. Use `localhost`, not `127.0.0.1`: the APIs only allow `http://localhost:5500`
(`ALLOWED_ORIGINS`), so requests from `127.0.0.1` are blocked by CORS. If VS Code Live Server is
running on 5500, stop it first.

### 5. Seed logins
| Email | Role |
|---|---|
| `admin@repairshop.test` | admin, opens `/admin/orders.html` |
| `ahmed.phone@repairshop.test` | technician (phone, at capacity), opens `/technician/jobs.html` |
| `omar.laptop@repairshop.test` | technician (laptop) |
| `youssef.tablet@repairshop.test` | technician (tablet, unavailable) |
| `karim.console@repairshop.test` | technician (console) |

They all use the same seed password, which is not stored in the repo (ask the team). The test
scenarios, such as overdue and warranty orders, are listed at the top of `database/seed.sql`.

### 6. Get a token for API testing
```bash
curl -s -X POST http://localhost:3001/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@repairshop.test","password":"<SEED_PASSWORD>"}'
```
Copy the `token` from the response and send it as `Authorization: Bearer <token>`:
```bash
curl -s http://localhost:3001/api/orders -H "Authorization: Bearer <token>"
```
Tokens last 8 hours. Postman collections for the three services are in `docs/postman/`.

### 7. Tests
```bash
node --env-file=.env --test
```
The tests that need the database only run when `DATABASE_URL` is set.

## Branching
`main` is always the working version. We work on `feature/<service>-<task>` branches, open a pull
request and merge with a merge commit so everyone's commits stay visible.
