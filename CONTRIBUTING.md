# Contributing — Team 02

## Who owns what
Only edit files you own. Need a change in someone else's file? Ask them, or open a PR and tag them.

| Owner | Backend | Frontend | Docs / other |
|---|---|---|---|
| **Shahd** (Service 1) | `services/orders-service/` | `admin/orders.*`, `admin/order.*`, `index.html` (login), `css/pages-orders.css` | `docs/api-contract-orders.md`, `docs/test-plan-orders.md` |
| **Engy** (Service 2) | `services/portal-service/`, `workers/send-notification/`, `workers/pickup-reminders/` | `track/`, `admin/notifications.*`, `css/pages-portal.css` | `infra/`, `docker-compose.yml`, `docs/*-portal.md` |
| **Jomana** (Service 3) | `services/technicians-service/`, `workers/stats-calculator/` | `technician/`, `admin/technicians.*`, `admin/performance.*`, `css/pages-technicians.css` | `database/`, `frontend/_headers`, deployment, `docs/*-technicians.md` |

**Shared files (owner: Shahd) — change only through a PR that all three see:**
`services/shared/*`, `frontend/css/tokens.css`, `frontend/css/components.css`,
`frontend/js/ui.js`, `api.js`, `config.js`, `layout.js`.
Need a new shared component or helper? Open a PR (or ask Shahd) — don't copy it into your service.

## Branches and pull requests
- `main` always works. **Never commit to `main` directly.**
- Branch per task: `feature/<service>-<task>`, e.g. `feature/portal-tracking-lookup`.
- Small commits with clear messages ("Add quote decision endpoint", not "update").
- Open a PR using the template; another teammate looks at it before merging.
- Merge with **"Create a merge commit"** (no squash) so everyone's commits stay visible.
- Before opening a PR: `git pull origin main` into your branch, run the tests, fix conflicts.

## Using the shared pieces
**Backend** (CommonJS, Express). Install once: `cd services/shared && npm install`.
```js
const { badRequest, notFound, conflict, asyncHandler, notFoundHandler, errorHandler } = require('../shared/errors');
const v = require('../shared/validate');           // v.string, v.money, v.oneOf, v.allowOnly, v.requireJson ...
const { assertTransition, nextStatuses, CLOSED_STATUSES } = require('../shared/statusRules');
const db = require('../shared/db');                 // db.query(sql, [params]) — always $1, $2 placeholders
const { requireAuth, hashPassword } = require('../shared/auth');
const { requireRole } = require('../shared/roles');
```
(Paths from a service's root folder; from `controllers/` use `../../shared/...`.)
- Every error: `{ "error": { "code", "message", "field"? } }` — throw the helpers, never `res.status(500).send(err)`.
- Last lines of every `app.js`: `app.use(notFoundHandler); app.use(errorHandler);`
- Lab 7 pattern: `app.js` (no `listen`), `server.js` (`app.listen` locally), `lambda.js` (`serverless-http`).
- CORS must allow `http://localhost:5500` (the `ALLOWED_ORIGINS` value).

**Frontend** (ES modules, no inline scripts — the CSP blocks them):
copy `frontend/templates/staff-page.html` + `.js` for a staff page, then
`import { api } from '../js/api.js'`, `import { toast, showApiError, statusBadge, ... } from '../js/ui.js'`.
Use classes from `components.css`; put page-only styles in your `pages-*.css`.

## Local setup
- **Node 20 or newer** (the Neon driver needs ≥ 19).
- Copy `.env.example` → `.env`. `JWT_SECRET` must be at least 32 characters:
  `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- Seed test password: ask the team privately
- Database (DEV ONLY — reset deletes all data), from the repo root:
  `node database/run-sql.js database/reset.sql --yes` → `node database/run-sql.js database/schema.sql` → `node database/run-sql.js database/seed.sql`
- Run all tests from the repo root: `node --test`
- Serve the frontend on port 5500 (8080 is taken on one of our laptops).

## Never commit
`.env`, real keys or passwords, `node_modules/`. If a secret is committed by mistake, tell the
team immediately — it must be changed, deleting the commit is not enough.
