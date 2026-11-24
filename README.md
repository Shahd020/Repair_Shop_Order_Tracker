# Repair Shop Order Tracker — Team 02
Intro to Cloud Computing, BUE. Shahd Moharam (Service 1 — Repair Order Lifecycle & Quotation),
Engy Oraby (Service 2 — Customer Portal & Notifications), Jomana Hany (Service 3 — Technician
Assignment & Workload).

## Architecture
Three-layer, event-driven app: HTML/CSS/JS frontend on Cloudflare Pages → Cloudflare Tunnel →
API Gateway + Lambda on Floci (AWS emulator) → Neon Postgres, S3, DynamoDB, SNS/SQS, SES,
EventBridge. Diagrams and the UI style guide are in docs/design/.

## Run it locally
All commands are for **Git Bash**, from the repo root unless they `cd` somewhere.

### 0. Once: tools and `.env`
- Node.js **20+**, Docker Desktop, **AWS CLI v2** (Lab 7 installation guide), Git Bash.
- `cp .env.example .env`, then fill in `DATABASE_URL` and `JWT_SECRET` — **ask the team
  privately** (never commit `.env`). All other values in `.env.example` are local test values.

### 1. Local AWS (Floci) — details in [infra/README.md](infra/README.md)
```bash
docker compose up -d            # Floci on http://localhost:4566 (container repair-shop-floci)
source infra/_lib.sh            # loads the `awsl` helper
bash infra/setup-all.sh         # bucket, tables, SNS/SQS/DLQ, secret, SES sender (safe to re-run)
bash infra/check.sh             # must say 13 PASS
```
Dashboard: http://localhost:4566/_floci/ui · stop with `docker compose down` (data stays in `floci-data/`).

### 2. Install
```bash
(cd services/shared && npm install)              # shared helpers — again after every pull that changes them
(cd services/orders-service && npm install)
(cd services/portal-service && npm install)      # once Service 2 exists
(cd services/technicians-service && npm install) # once Service 3 exists
```

### 3. Start the services (one Git Bash window each)
| Service | Port | Command |
|---|---|---|
| orders-service (Service 1) | 3001 | `cd services/orders-service && npm run dev` |
| portal-service (Service 2) | 3002 | `cd services/portal-service && npm run dev` |
| technicians-service (Service 3) | 3003 | `cd services/technicians-service && npm run dev` |
| frontend | 5500 | `npx --yes http-server@14.1.1 frontend -p 5500 -a 127.0.0.1 -c-1` |

- `npm run dev` = `node --watch --env-file=../../.env server.js` (reloads when you save a file).
- The frontend must be served from the **`frontend/` folder** on port **5500** (the only origin the
  APIs allow — `ALLOWED_ORIGINS`). `-a 127.0.0.1` keeps it private to your laptop; `-c-1` turns off
  caching. VS Code **Live Server** also uses 5500 but serves the whole repo — stop it first (or set
  its root to `/frontend`).
- Open **http://localhost:5500** → staff sign-in. Customer portal: http://localhost:5500/track/

> ⚠️ **Always open `http://localhost:5500` — not `http://127.0.0.1:5500`.** The browser treats
> `localhost` and `127.0.0.1` as different origins, and the APIs only allow
> `http://localhost:5500` (`ALLOWED_ORIGINS`). From `127.0.0.1` every request is blocked by CORS and
> the login says "Can't reach the server". (`http-server` prints a `127.0.0.1` link — don't click it.)

### 4. Seed logins
| Email | Role |
|---|---|
| `admin@repairshop.test` | admin → `/admin/orders.html` |
| `ahmed.phone@repairshop.test` | technician (phone, at capacity) → `/technician/jobs.html` |
| `omar.laptop@repairshop.test` | technician (laptop) |
| `youssef.tablet@repairshop.test` | technician (tablet, unavailable) |
| `karim.console@repairshop.test` | technician (console) |

All use the same seed test password — **ask the team privately**; it is not written anywhere in the
repo. Test scenarios (overdue, warranty, reminders…) are listed at the top of `database/seed.sql`.

### 5. Get a token for API testing
**Postman:** `POST http://localhost:3001/api/auth/login`, header `Content-Type: application/json`,
body `{ "email": "admin@repairshop.test", "password": "…" }`. In the request's **Scripts →
Post-response** add `pm.environment.set("token", pm.response.json().token);` and send
`Authorization: Bearer {{token}}` on later requests. Use a Postman *environment*, not globals.

**Git Bash:**
```bash
read -rsp "Seed password: " PW; echo
TOKEN=$(node -e 'console.log(JSON.stringify({email:"admin@repairshop.test",password:process.argv[1]}))' "$PW" \
  | curl -s -X POST http://localhost:3001/api/auth/login -H 'Content-Type: application/json' -d @- \
  | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).token))')
curl -s http://localhost:3001/api/orders -H "Authorization: Bearer $TOKEN"
```
Tokens last 8 hours. API details: `docs/api-contract-*.md`; events: `docs/events.md`.

### 6. Tests
```bash
node --env-file=.env --test     # every test in the repo; live Neon tests run when DATABASE_URL is set
```

## Ports
orders 3001 • portal 3002 • technicians 3003 • frontend 5500 • Floci 4566

## Branching
`main` is always the working version. Work on `feature/<service>-<task>` branches and open a
pull request using the template. Use merge commits (no squash) so everyone's commits stay visible.
