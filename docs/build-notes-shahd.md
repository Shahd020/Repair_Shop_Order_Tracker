# Build notes — Shahd Moharam (Service 1 + shared foundation)

Running log of what I built, why, and the problems I solved. Used for my Individual
Contribution Statement and oral discussion.

---

## 2026-11-22 — Repository setup (commit `6b8062e` on main)

**What:** Created the folder structure and the starter files every teammate needs.

| File | What it does |
|---|---|
| `.gitignore` | Stops Git tracking `node_modules/`, logs, build output and above all `.env` (real secrets). `!.env.example` re-allows the safe template. |
| `.gitattributes` | Forces LF line endings for text files (we work on Windows and others may not) so diffs don't fill with fake changes; marks images/fonts as binary so Git never alters them. |
| `.env.example` | Lists every setting the app needs with secrets left empty. Copy to `.env` and fill in locally. |
| `.github/pull_request_template.md` | Auto-fills every PR with: what changed, which service, how it was tested, a safety checklist. |
| `README.md` | Team, architecture summary, how to run locally, ports, branching rules. |
| `docs/design/` | Style guide (HTML + PNG), architecture diagram and ER diagram (draw.io + PNG). |

**Decisions**
- Empty folders are kept in Git with `.gitkeep` files (Git does not track empty folders).
- Branching: `main` is always working; all work happens on `feature/<service>-<task>`
  branches merged by pull request with merge commits (no squash) so each person's commits
  stay visible for marking.

**Problem solved:** The first `git status` showed `docs/design/` only had `.gitkeep` — the
design files had not been copied in. We stopped before committing, added them, re-checked,
then committed. Also verified with `git check-ignore` that `.env` is ignored and
`.env.example` is not.

---

## 2026-11-22 — Shared UI foundation, part 1: fonts + `tokens.css` (branch `feature/shared-foundation`)

**What:** `frontend/fonts/` (5 IBM Plex `.woff2` files) and `frontend/css/tokens.css`.

**What `tokens.css` does:** it is the single place where the product's colours, spacing,
radius, shadows and fonts are defined as CSS variables (e.g. `--accent`). Every other CSS
file uses `var(--accent)` instead of a hex code, so all three services look like one product
and a colour can be changed in one place.

Sections of the file:
1. `@font-face` — tells the browser where our font files are. `font-display: swap` shows
   text in a fallback font until IBM Plex loads, so text is never invisible.
2. `:root` tokens — the 42 values copied exactly from the style guide (checked with a
   script that diffs both files), plus a few *named* versions of colours the guide had
   written directly inside its component rules (warranty, priority, toast edges...), and a
   type scale (`--fs-h1` etc.) from the guide's typography section.
3. Base element styles — page font/colour/background, `font: inherit` on form controls
   (browsers don't do this by default), mono font for codes, and the keyboard focus ring.

**Decisions**
- **Fonts self-hosted, extracted from the style guide** (it embeds them as base64) with a
  small Node script, so we use the exact same font files as the design. Self-hosting is
  required because our Content-Security-Policy (`_headers`) blocks external font sites.
- **Focus ring uses `:focus-visible`**: it shows for keyboard users, not on every mouse
  click. A transparent `outline` is kept so Windows High Contrast mode still shows focus.
- **`prefers-reduced-motion`**: animations are switched off for users who ask their OS for
  less motion (accessibility).
- The guide's demo-only classes (`.sg`, swatches, principles row, phone frame) are NOT
  copied — they only exist to display the guide.

**Agreed deviations from the style guide** (team decision)
1. Skeleton loading uses a flat pulsing bar, not the guide's gradient (our rules ban gradients).
2. Real focus/hover states added (the guide only fakes focus with a demo class).
3. Status → badge class/label mapping lives in one place in `ui.js`.
4. **Colour contrast (WCAG AA = 4.5:1 for normal text).** Measured every text/background
   pair with a small Node script. The guide's tokens stay exactly as designed, but some
   *uses* change, via new named tokens:
   - White text on `--accent` is only 3.6:1 → primary buttons use `--accent-btn`
     (= `--accent-hover` #C94A08, 4.7:1) and hover `--accent-btn-hover` #A83E06 (6.2:1).
   - `--ink-3` (3.1:1) is used only for icons and borders (they need 3:1); placeholder and
     stepper text use `--ink-2` (6.4:1).
   - Diagnosing badge text #8A6D00 was 4.42:1 → `--st-diagnosing-text` #846800 (4.77:1).
   - Banner link #C94A08 on the tint was 4.06:1 → uses `--accent-btn-hover` (5.4:1).

---

## 2026-11-22 — Shared UI foundation, part 2: `components.css`

**What:** every reusable piece of the UI, built once so all three services share it:
utilities, brand mark, status/priority badges, buttons, form fields, toast, banner,
confirm dialog, empty state, skeleton, stat tiles, timeline, quote table, data table,
staff app shell (sidebar + top bar + filters) and the customer portal (stepper, quote card).

**Decisions**
- **Badges are keyed on the exact database status**: `<span class="badge"
  data-status="awaiting_approval">`. The CSS colours it, so nobody needs a separate
  status→class table. The guide's names (`.awaiting`, `.repair`, `.stopped`) were short
  but could clash with other classes; `returned_unrepaired` and `cancelled` both use the
  "stopped" red. Notification statuses (queued/sent/failed) reuse the same colours.
- **Accessibility built into the markup patterns:**
  - active nav link uses `aria-current="page"`, current stepper step uses `aria-current="step"`
    — the style comes from the same attribute a screen reader announces;
  - the overdue toggle is a real `<input type="checkbox">` drawn as a switch, so keyboard
    and screen readers work without extra JavaScript (the guide's version was just an `<i>`);
  - error state = `aria-invalid="true"` + `.has-error`, message linked with `aria-describedby`;
  - confirm dialog uses the native `<dialog>` element (`showModal()`): it traps focus and
    Esc closes it — replaces the banned browser `confirm()`.
- **Tables are wrapped in `.table-wrap`** — `border-radius` doesn't work on a table with
  collapsed borders, so the wrapper draws the rounded border and also scrolls if too wide.
- **Toggle "on" colour is `--ink`** (dark), not accent — accent is reserved for the one
  main action. The guide's mock-up used grey and never showed the knob moving.
- **Mono numbers use weight 500**: we only have Plex Mono 400/500, so 600 would be faked
  by the browser.
- Layout shells (sidebar, portal) live here, not in `pages.css`, because all three services
  use the same shell. `pages.css` is only for one-off page layouts.

---

## 2026-11-22 — Shared UI foundation, part 3: `ui.js`

**What:** the JavaScript half of the components. CSS decides how things *look*; `ui.js`
*creates and controls* them, so every screen in all three services behaves the same.

| Function(s) | What it does |
|---|---|
| `el(tag, attrs, ...children)` | Builds an element in one line. Text is added with `textContent`, never `innerHTML`. |
| `statusBadge`, `overdueBadge`, `warrantyBadge`, `priorityTag`, `STATUS_LABELS` | Turn database values (`awaiting_approval`) into badges with readable labels — the ONE place labels live. |
| `money`, `shortDate`, `dateTime` | `1396.5` → `1,396.50 EGP`; ISO dates → `24 Nov` / `20 Nov, 16:40`. |
| `toast` | Dark message bottom-right, disappears after 4 s. Errors use `role="alert"` so screen readers read them at once. |
| `showBanner` / `clearBanner` | A message that stays (e.g. the whole page failed to load). |
| `confirmDialog` | Replaces `confirm()`. Returns a Promise → `true`/`false`. Focus starts on the safe (cancel) button. |
| `enableInlineValidation`, `checkForm`, `setFieldError`, `clearFieldError` | Check each field when the user leaves it, using the HTML rules on the input (`required`, `pattern`, `min`…), and show our own message under it. |
| `showApiError` | Shows a backend error properly: 400 with a known field → under that field; everything else → red toast (or banner). Never raw JSON. |
| `withLoading` | Disables the button and shows "Saving…" while a request runs; `finally` restores it even if the request fails. Stops double-submits. |
| `skeletonRows`, `skeletonBlock`, `doneLoading` | Grey pulsing placeholders while loading; `aria-busy` tells screen readers to wait. |
| `emptyState`, `emptyTable` | "Nothing here" message + the main action. |

**Decisions**
- **ES module** (`export` / `import`, `<script type="module">`): each page imports only what
  it needs, and nothing is added to global variables that could clash between teammates.
- **XSS protection**: backend data only ever goes through `textContent`. Tested by showing a
  toast containing `<img src=x onerror=alert(1)>` — it appears as plain text.
- **Browser validation is for convenience only** — the server still validates everything
  (module rule 4). `form.noValidate = true` hides the browser's own pop-up bubbles so our
  styled messages show instead.

**Problem solved:** ES modules do not load from `file://` (browser security), so testing
needs a local web server. Port 8080 turned out to be taken on my laptop by a Windows program
("AgentService"), so the test server used port 5500.

**Team decision (agreed 2026-11-22):** 400 errors may carry an optional `field` key —
`{ "error": { "code": "VALIDATION_ERROR", "message": "...", "field": "serial_number" } }` —
so the frontend can show the message next to the right input. Without `field`, the message
goes in a toast.

**Team decision:** the frontend moved from port 8080 to **5500** for everyone (README +
`.env.example` `ALLOWED_ORIGINS=http://localhost:5500`), committed on its own.

---

## 2026-11-22 — Shared backend, part 1: `services/shared/errors.js`

**What:** the one place that decides how every error from every service looks.
- `AppError` = an error we *expect* (bad input, not found, wrong role). It carries a status,
  a code and a message (and optionally `field`).
- Shortcuts so code reads like English: `badRequest(msg, field)` 400, `invalidTransition`
  400, `unauthorized` 401, `forbidden` 403, `notFound` 404, `conflict(msg, code)` 409,
  `unsupportedMediaType` 415, `tooManyRequests` 429.
- `errorHandler` (last middleware in `app.js`) turns any error into the JSON response:
  1. `AppError` → its status + `{ error: { code, message, field? } }`;
  2. errors from `express.json()` (broken JSON, body too large, wrong charset) → 400/415;
  3. anything else is a bug/outage → **500 with a generic message**. Details + stack trace
     are logged on the server only (CloudWatch on Lambda), never sent to the client.
- `notFoundHandler` → unknown routes get a 404 in our format instead of an HTML page.
- `asyncHandler(fn)` → Express 4 doesn't catch errors in `async` functions (the request
  would hang forever); this wrapper passes them to `errorHandler`.

**Decisions**
- "Body too large" would normally be **413**, which is not in our allowed status list, so it
  is a 400 with a clear message.
- Server logs are one JSON line per error → easy to search in CloudWatch Logs later.

**Testing:** 7 automated tests with Node's built-in test runner (`node:test`, nothing to
install): `node --test "services/shared/test/*.test.js"`. One test simulates a DB crash whose
message contains "password=secret" and checks it reaches the log but **not** the client.

**Problem solved:** `node --test services/shared/test/` failed on Node 24 — it treats a
folder argument as a file. Fix: pass a glob pattern in quotes.

---

## 2026-11-22 — Shared backend, part 2: `validate.js`

**What:** small check functions every controller uses: `string`, `integer`, `number`, `money`
(≥ 0, 2 decimals), `boolean`, `oneOf` (fixed list), `email`, `egyptianPhone` (010/011/012/015
+ 8 digits), `id`; plus `allowOnly` (rejects unexpected fields, so nobody can sneak in
`{ "status": "collected" }`) and `requireJson` middleware (non-JSON body → 415).
Each returns a *clean* value (trimmed, real number) or throws `badRequest(message, field)`.

**Decision:** messages are built from a `label` ("Initial estimate must be 0 or more.") so
all three services phrase errors the same way.

**Tests:** 11 tests (`node --test` from `services/shared` — with no path it finds all test
files; this form works on Node 18–24, unlike passing a folder).

---

## 2026-11-22 — Shared backend, part 3: `statusRules.js`

**What:** the repair workflow as a table (`TRANSITIONS`: from-status → allowed next
statuses). `isAllowed(from, to)`, `nextStatuses(from)` (used to show only valid buttons),
`assertTransition(from, to)` (throws 400 `INVALID_TRANSITION`, or 400 on field `status` for an
unknown value) and `CLOSED_STATUSES` (collected, returned_unrepaired, cancelled).

**Why one shared file:** three services change statuses (my PATCH, Engy's quote decision,
Jomana's active-job count). If each had its own copy, they could disagree. `CLOSED_STATUSES`
defines both "not overdue" and "not an active job", so those can't drift either.

**Decision:** the rules are data (a lookup table), not a chain of if-statements — easier to
read, and the test checks all 64 from→to combinations against the spec.
Arrays are frozen and `nextStatuses` returns a copy, so no caller can change the rules.

---

## 2026-11-22 — Shared backend, part 4: `db.js` (Neon Postgres)

**What:** `query(text, params)` → rows, `queryOne` → one row or `null`,
`transaction([{text, params}, ...])` → all statements succeed or none are saved,
`checkConnection()` → database time (`npm run db:check` from `services/shared`).

**Decisions**
- **Neon HTTP driver** (`@neondatabase/serverless`, `neon()`): each query is one HTTPS request,
  no open connection to manage — ideal for Lambda, which freezes between requests.
- **`DATABASE_URL` is read on first use**, not at load time, so the Secrets Manager loader can
  set it at Lambda start-up before any query runs. Missing URL → clear error in the log,
  generic 500 to the client.
- **Always `$1, $2` parameters**, never string-joined SQL → prevents SQL injection.
- Limitation to remember: Neon HTTP transactions send all statements at once, so one
  statement can't use the JS result of a previous one — use `RETURNING`/sub-selects in SQL.

**Tests:** "missing URL gives a clear error" always runs; a live test (connect, parameterised
query, transaction) runs only when `DATABASE_URL` is set — skipped tonight because the Neon
database isn't set up yet (Jomana).

---

## 2026-11-22 — Shared backend, part 5: `auth.js` + `roles.js`

**What**
- `signToken(user)` → JWT with `sub` (user id), `role`, `name`; HS256; expires in 8 h.
- `requireAuth` middleware → reads `Authorization: Bearer <token>`, verifies it, sets
  `req.user = { id, role, name }`; otherwise 401 ("Please log in…" / "Your session has expired…").
- `hashPassword` / `checkPassword` (bcryptjs, cost 10) — shared so my login and Jomana's
  "create technician" hash passwords the same way.
- `requireRole('admin', ...)` → 403 for a logged-in user with the wrong role, 401 if no user.

**Security decisions (good oral-exam points)**
- **Algorithm pinned to HS256 when verifying** → blocks forged tokens that claim `alg: none`.
- **`JWT_SECRET` must be ≥ 32 characters**, read on first use (Secrets Manager loader can set
  it at start-up). Missing → 500 in the log, never a 401, and the secret is never logged.
  Generate one with: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
- **Role typos fail at start-up** (`requireRole('admn')` throws) instead of silently locking
  everyone out.
- The JWT is *signed*, not encrypted — anyone can read the payload, so it holds only id,
  role and name, never anything secret.

**Tests (11):** round trip, missing/malformed header, tampered payload (technician changed
to admin), wrong secret, `alg: none`, expired, short secret, bcrypt hash/compare, roles
401/403/pass, role typo.

---

## 2026-11-22 — Shared backend, part 6: `services/shared/package.json`

**What:** lists the libraries the shared files need — `@neondatabase/serverless`,
`jsonwebtoken`, `bcryptjs` — with exact versions pinned in `package-lock.json`, plus scripts
`npm test` and `npm run db:check`. `node_modules/` is git-ignored.

**Why install inside `services/shared`:** Node looks for a package in the `node_modules` folder
next to the file that `require`s it, so the shared files need their own install. Added to the
README run steps.

**Problem solved:** the README said Node 18+, but the Neon driver requires Node ≥ 19
(found by checking each package's `engines` field). Set `"engines": { "node": ">=20" }` —
Node 20 is also the oldest supported Lambda runtime.

---

## 2026-11-22 — Frontend, part 4: `config.js` + `api.js`

**`config.js`** — the only values that differ between laptop and deployment:
- Locally there is no API Gateway, so `apiUrl()` maps the path prefix to the service port
  (`/api/auth`, `/api/orders` → 3001; `/api/tracking`, `/api/notifications` → 3002;
  `/api/technicians`, `/api/assignments` → 3003). Deployed, everything goes to ONE tunnel URL.
- Turnstile site key (Cloudflare's always-pass test key locally), login page, 15 s timeout.
- A Quick Tunnel URL changes on every restart → update `DEPLOYED_API_URL` and redeploy.

**`api.js`** — the one `fetch` wrapper: `api.get/post/put/patch/delete`.
- Sends JSON, adds `Authorization: Bearer <token>`, aborts after 15 s.
- Error responses → `ApiError { status, code, message, field }` = exactly what `showApiError` reads.
- Body read as text first, so an empty body or an HTML error page (e.g. 502 from the gateway)
  can't crash `JSON.parse`. Network down → status 0 "Can't reach the server…".
- **Token in `sessionStorage`** (cleared when the tab closes — a shared workshop PC doesn't
  stay logged in overnight). `getUser()` is for display only; the server decides permissions.
- **401 on a request that carried a token** = expired session → clear it, go to
  `/index.html?expired=1`. A 401 on the login request itself (no token) just shows the error.

**Tests:** 9 tests in `tests/frontend/api.test.mjs` with fake `window`, `sessionStorage` and
`fetch`. Kept outside `frontend/` so test files are not published to Cloudflare Pages.
Run every test in the repo with `node --test` from the root (48 tests, 1 skipped = live DB).

**Note for every service:** CORS must allow `http://localhost:5500` (from `ALLOWED_ORIGINS`),
because locally the page (port 5500) and the APIs (3001–3003) are different origins.

---

## 2026-11-22 — Frontend, part 5: shared staff layout + customer portal shell

**What**
- `frontend/js/layout.js` — builds the sidebar from ONE list (`NAV`) holding all five links
  with their page address and allowed roles: admin → Orders, Technicians, Performance,
  Notifications; technician → Orders, My jobs. `initStaffPage({ nav, roles })` checks the
  login (none → login page, wrong role → own start page), inserts the sidebar, returns the user.
  `setNavCount(key, n, { alert })` shows counts; the "Log out" button clears the session.
- `frontend/templates/staff-page.html` + `.js` — the page to copy for every staff screen.
- `frontend/track/index.html` + `track.js` — customer portal shell (header + empty body) for Engy.
- `frontend/css/pages-orders.css`, `pages-portal.css`, `pages-technicians.css` — one page-style
  file per person instead of one shared `pages.css`, so nobody edits the same file.

**Decisions**
- **Page addresses fixed now** (`/admin/orders.html`, `/technician/jobs.html`,
  `/admin/technicians.html`, `/admin/performance.html`, `/admin/notifications.html`), each
  page's JS next to its HTML → nobody ever needs to edit the shared navigation.
- Hiding links and redirecting is **convenience only** — the server checks the role on
  every request (`requireRole`).
- **No inline `<script>` in pages** — the CSP (`_headers`) only allows script files from our
  own site. Related fix in `ui.js`: `el()` now sets `style` via `element.style.cssText`, because
  CSP blocks style attributes set with `setAttribute`.

**Tests:** rendered in headless Chrome with a fake login and checked the screenshots: admin
sees 4 links + counts; technician sees Orders + My jobs; logged-out visitor is redirected to
`/index.html` (the login page, which comes with the login route in orders-service).
Problem: headless Edge's `--dump-dom` printed nothing from Git Bash → used Chrome
`--screenshot` instead.

---

## 2026-11-22 — Team docs: per-person docs + `CONTRIBUTING.md`

- Six docs (`api-contract-{orders,portal,technicians}.md`, `test-plan-*.md`) with the same
  headings, one per person → no edit conflicts, consistent format.
- `CONTRIBUTING.md`: folder ownership table, list of shared files that change only by PR,
  branch/PR rules (merge commits, no squash), how to import the shared helpers, Node ≥ 20,
  how to generate a strong `JWT_SECRET`, run all tests with `node --test`.

---

## 2026-11-24 — Phase 1, endpoint 1: `POST /api/auth/login` (branch `feature/orders-service`)

**What:** the orders-service skeleton (Lab 7 structure) and the login endpoint.
- `app.js` builds the Express app **without** `listen()`; `server.js` calls `listen(3001)` on my
  laptop; Phase 3's `lambda.js` will wrap the same `app.js` with `serverless-http`.
- `routes/auth.routes.js` → `controllers/auth.controller.js` → `services/auth.service.js`:
  the route picks the middleware (`requireJson`), the controller validates the body
  (`allowOnly`, `email`, `password`), the service queries Neon and checks the password.
- `npm run dev` = `node --watch --env-file=../../.env server.js` — Node's built-in `.env`
  loading and auto-restart, so no `dotenv`/`nodemon` packages.
- New shared `services/shared/cors.js`: the browser blocks responses from another origin unless
  the API allows it. Allow-list from `ALLOWED_ORIGINS`; preflight `OPTIONS` answered with 200
  (204 is not in our allowed status list); unknown origins get no CORS header. 5 tests.

**Security decisions (oral-exam points)**
- **Same 401 message** for unknown email and wrong password → nobody can find out which emails
  are registered.
- **Dummy bcrypt hash for unknown emails** → both cases do one DB query + one bcrypt compare, so
  response time doesn't reveal it either. Measured: both ~0.14–0.37 s; the bigger outliers were
  Neon network latency, not the code.
- **Password never trimmed** (spaces can be part of it); only checked for presence and length.
- `app.disable('x-powered-by')` → responses don't advertise Express.
- Response includes `technicianId` (technicians have their own id in the `technicians` table),
  so the frontend's "My jobs" page knows which id to ask for.

**Tested (curl):** wrong password / unknown email → 401 same message; missing/invalid email,
missing password, unknown field → 400 with `field`; broken JSON → 400 `INVALID_JSON`; form data
→ 415; unknown route → 404; CORS preflight from :5500 allowed, other origin gets no header;
no `X-Powered-By`. All 53 repo tests pass.

---

## 2026-11-24 — Phase 1, endpoint 2: `POST /api/orders`

**What:** an admin registers a repair. `routes/orders.routes.js` (auth → role → JSON) →
`controllers/orders.controller.js` (validates 9 fields) → `services/orders.service.js`.
New `services/trackingCode.js` makes the codes.

**How it works — one SQL statement with CTEs** (`WITH name AS (...)` = named steps):
`existing` customer by phone → `new_customer` (insert only if none) → `customer` →
`warranty` (same serial collected in the last 30 days?) → `new_order` (due date from priority) →
`history` (first `status_history` row). Postgres runs ONE statement atomically, so there can
never be an order without its history row, or a customer without an order — and it's one
round trip to Neon. (Neon's HTTP transactions can't pass a value from one statement to the
next; CTEs can.)

**Decisions**
- **Tracking code** `RS-` + 6 characters from 32 look-alike-free characters (no 0/O/1/I) →
  ~1 billion codes. Made with `crypto.randomInt` (secure), not `Math.random` (predictable), so
  nobody can guess another customer's code. If a code already exists (unique violation `23505`),
  the service tries a new one (max 5 times).
- **Due date and warranty calculated in SQL with `NOW()`** → one clock (the database's), not my laptop's.
- **Serials stored in capitals** → `sn-phone-001` and `SN-PHONE-001` count as the same device for warranty.
- **Customer matched by phone**; an existing customer is reused unchanged (no silent overwrite).
- **Flat request body** (`customerName`, `customerPhone`…) → each 400 `field` is exactly the form
  input's name, so `ui.js` can show the message under the right input.
- Middleware order: `requireAuth` (401) → `requireRole('admin')` (403) → `requireJson` (415),
  so an anonymous user never learns anything about the body rules.

**Tested:** 4 unit tests for tracking codes (format, no look-alikes, randomness). API:
no token → 401, technician → 403, bad token → 401, not JSON → 415, 8 validation cases → 400
with the right `field` (incl. `"Phone"` with a capital, estimate −200, sneaky `status` field).
Real create with serial `sn-phone-001` → 201, `isWarranty: true` (seed RS-7K4Q9P collected
2 days ago), `dueAt` = created + 2 days (High), serial saved as `SN-PHONE-001`, history row
`null → received` by admin. All 57 repo tests pass.
Test order **RS-3HQ356** (id 13, customer "Test Customer") stays in Neon until the next re-seed.

---

## 2026-11-24 — Phase 1, endpoint 3: `GET /api/orders` with filters

**What:** the list for the Orders screen (admin + technician). Optional, combinable filters
`status`, `priority`, `overdue=true|false`, `search` (tracking code, customer name, phone,
serial, device model). Response `{ orders, summary }`.

**How the filters become SQL — `buildListFilters()`:** each filter that is present adds one
condition with a numbered placeholder (`o.status = $2`) and pushes the VALUE into `params`.
User input never goes into the SQL text, so it can't change the query (SQL injection) — a unit
test sends `x'; DROP TABLE repair_orders; --` and checks it only appears in `params`.
It's a pure function (no database), so it's unit-tested on its own.

**Decisions**
- **Search** uses `ILIKE '%term%'` (case-insensitive "contains") on 5 columns with ONE
  placeholder. `%` and `_` are wildcards in LIKE, so `escapeLike()` makes them literal —
  searching `%` returns nothing instead of everything.
- **Overdue is calculated in SQL** (`due_at < NOW()` and not closed), with the closed list
  passed as `$1` from `statusRules.CLOSED_STATUSES` — never copied into this service.
- **Sorting like the style guide table:** open first → overdue at the top → nearest due date.
- **`summary` counts ALL orders** (open, overdue, total), not the filtered ones — the top bar
  and sidebar must not change when a filter is applied. Runs in parallel with the list
  (`Promise.all` → two HTTPS requests to Neon at once).
- **Unknown query params are rejected** (`allowOnly`) — a typo like `?prioirty=High` would
  otherwise silently return everything.
- **Safety cap of 500 rows** (no pagination needed for one shop).
- **Response change:** orders now carry `technician: { id, name }` (for the table's
  Technician column) instead of `technicianId`; `isOverdue` comes from the database clock.

**Tested:** 6 unit tests (placeholders, overdue, 5-column search, SQL-injection attempt,
`escapeLike`). Live (read-only): all 15 orders sorted correctly (2 overdue on top, closed at
the bottom); technician token allowed; `overdue=true` → 2; `status=ready_for_pickup` → 2;
`search=mariam` → 3; `search=sn-phone-001` → 4; combined filters → 3; `search=%` → 0; summary
`{ total 15, open 11, overdue 2 }` unchanged by every filter. Errors: no token 401; bad/
wrong-case/repeated status, misspelled param, `overdue=yes`, 101-character search → 400 with
`field`. All 63 repo tests pass.

---

## 2026-11-25 — Phase 1, endpoint 4: `GET /api/orders/:id`

**What:** everything the Order detail screen needs in ONE response: the order, `statusHistory`
(timeline, newest first, with who made each change), `quote` (breakdown incl. `labourCost` and
`exceedsBy`) and `nextStatuses` (which status buttons to show).

**How:** three independent queries (order, history, quote) run in parallel with `Promise.all`,
so the page waits for one round trip to Neon, not three. No order → 404 "Order not found.";
`:id` must be a positive whole number → otherwise 400 with `field: id`.
The `SELECT … JOIN` for an order now lives in one constant (`ORDER_SELECT`) shared by the list
and the detail, so both always return exactly the same shape.

**Decisions**
- **`nextStatuses` comes from the backend** (new `services/transitions.js`) so the frontend
  never repeats the workflow rules. It is `statusRules.nextStatuses()` MINUS two kinds of move
  that don't happen by button:
  - `diagnosing → awaiting_approval` only by **creating a quote** (you can't wait for approval of
    a quote that doesn't exist);
  - `awaiting_approval → in_repair / returned_unrepaired` is the **customer's decision** in the
    portal (Service 2).
  PATCH (endpoint 5) will enforce exactly the same rule. A test checks that no button is ever
  offered for a move `statusRules` forbids.
- `changedBy: null` in the history = the customer (portal decisions have no user account).
- Money from Neon arrives as strings → converted with `Number()`; `exceedsBy` rounded to 2 decimals.

**Tested:** 5 unit tests (buttons for every status, never outside `statusRules`, the two
explanations, the style-guide quote 850 + 2.5 h × 150 + 171.50 VAT = 1,396.50 exceeding 1,100 by
296.50). Live (read-only): RS-3MX8TQ awaiting → no buttons, quote 1,710 exceeds 1,500 by 210;
RS-7K4Q9P collected → full 6-step timeline with names; RS-W5G8DT diagnosing → buttons
returned_unrepaired + cancelled, quote null; RS-T6B2KD cancelled → no buttons; technician token
→ 200. Errors: 9999 → 404; abc / 0 / -5 / 2.5 → 400 `field: id`; no token → 401.
All 68 repo tests pass.

---

## 2026-11-25 — Shared pieces for the team: status change, events, login page, setup guide

### `services/shared/statusChange.js` — `applyStatusChange({ orderId, toStatus, changedBy, client })`
The ONE way any service changes a status (my PATCH, my quote, Engy's quote decision). In one
**interactive transaction**: `SELECT … FOR UPDATE` (locks the row — a second request for the same
order waits) → `statusRules.assertTransition` → `UPDATE repair_orders` (+ `collected_at` when
collected) → `INSERT status_history` → `COMMIT`; any error → `ROLLBACK`. `changedBy = null` means
the customer. Passing `client` lets the caller do more work in the SAME transaction (Engy: update
the quote decision together with the status).
- **Why a new `db.withTransaction()`:** Neon's HTTP transactions send all statements at once, so
  you can't read the status, decide in JS, then write. The WebSocket `Client` can. One connection
  per transaction, closed afterwards (safe in Lambda). Node 20 has no built-in WebSocket → `ws`.
- **Tests:** 6 unit tests with a fake client (exact query order, collected flag, customer = NULL,
  forbidden move writes nothing, 404, bad input) + 2 **live** tests on Neon inside a transaction
  that is always rolled back (RS-H8N3RW → collected sets `collected_at` + history; afterwards the
  row is unchanged).

### `services/shared/events.js` — `publishOrderEvent(change)` + `docs/events.md`
Publishes `ORDER_STATUS_CHANGED` `{ type, eventId, orderId, trackingCode, fromStatus, toStatus,
changedAt, changedBy }` to SNS `order-events` (`SNS_TOPIC_ARN`, `AWS_ENDPOINT_URL`).
- **Publish AFTER the commit** — otherwise a failed commit could still send an email.
- **A failed publish never fails the request:** the change is already saved; throwing would show
  "failed" for something that succeeded and a retry would get `INVALID_TRANSITION`. It logs one JSON
  line `ORDER_EVENT_PUBLISH_FAILED` and returns `{ published: false }`. (Later improvement: outbox table.)
- `eventId` (UUID) lets the consumer skip a duplicate delivery (SQS is "at least once").
- **Problem solved:** the AWS SDK's connection-refused error has an EMPTY message, so the log said
  `"error":""` → now falls back to `err.code` (`ECONNREFUSED`).
- **Tested:** 4 unit tests (fake SNS) + end to end on Floci: published → received from
  `notification-queue` with `JSON.parse(JSON.parse(body).Message)`, same `eventId` → deleted.

### Login page — `frontend/index.html`, `frontend/js/login.js`, styles in `pages-orders.css`
Email + password (labels above, required `*`, format hint), inline validation on blur, button
"Signing in…" and disabled during the request, `POST /api/auth/login` via `api.js` with
`auth: false`, `saveSession(token, user)` (what `api.js`/`layout.js` read), then
`homeFor(role)`: admin → `/admin/orders.html`, technician → `/technician/jobs.html` (placeholders
until Phase 2; the technician one is Jomana's to replace). 401 → the backend's message in a red
banner, password cleared; 400 → message under the field; `?expired=1` → "Your session has expired."
- **Tested in headless Chrome via the DevTools protocol** (8 checks: title, expired banner,
  "Enter your email." / "Enter your password.", invalid email on blur, loading state, 401 banner
  "Email or password is incorrect.", redirect + active nav for admin and technician). Screenshots
  match the style guide.
- **Found:** port 5500 was taken by VS Code **Live Server**, serving the WHOLE repo on all network
  interfaces (it hides `.env`, but `floci-data/` and `services/` were reachable), and from the repo
  root our `/css/...` paths break. README now serves only `frontend/` on `127.0.0.1:5500` with
  `npx http-server`. CORS confirmed: a page on port 5501 is blocked by the browser.

### README "Run it locally" + `.env.example`
Floci + infra steps, installs, the 3 services + frontend with ports, seed logins ("ask the team
privately" for the password), how to get a token (Postman + Git Bash), tests. `.env.example` now has
the local test values (SNS topic ARN, `NOTIFICATION_QUEUE_URL`, SES sender, Cloudflare's public
Turnstile TEST secret) — only `DATABASE_URL` and `JWT_SECRET` stay empty.

---

## 2026-11-27 — Phase 1, endpoints 5 + 6 (branch `feature/orders-status-quote`)

### `PATCH /api/orders/:id/status` (endpoint 5)
One transaction: `lockOrder()` (`SELECT … FOR UPDATE OF o` — with a LEFT JOIN only the order row
can be locked) → who may act → button rule (`transitions.js`) → `applyStatusChange({ client })`
(statusRules check, update, `status_history`) → COMMIT → `publishOrderEvent()` → return the fresh
order detail + `eventPublished`.
- **Decisions (made to keep moving; one line each to change):** a technician may only change orders
  **assigned to them** (403); **only admins cancel** (403). A legal move that isn't a button gets a
  400 `INVALID_TRANSITION` that explains where it happens ("Create a quote…", "The customer
  approves…").

### `POST /api/orders/:id/quote` (endpoint 6)
Same lock + who-may-act; only `diagnosing` (else 409 `QUOTE_NOT_ALLOWED`) and no quote yet (else
409 `QUOTE_EXISTS`, also guaranteed by the unique `quotes.order_id`). Insert the quote AND move
`diagnosing → awaiting_approval` in the SAME transaction, then publish the event.
- **`quoteMath.js`** (pure, unit-tested): `labour = hours × 150` (**0 for warranty**), VAT 14%,
  calculated in **piastres** (whole numbers) so `0.1 + 0.2`-style float errors can't reach money.
  Rate and VAT come from config (`LABOUR_RATE`, `VAT_RATE`, defaults 150 / 0.14) as the spec asks.
- **Decision:** admins may create quotes too (spec says technician) — otherwise an unassigned
  warranty order could never be quoted.
- The client can't send its own `total` (unknown field → 400): the server calculates every number.

### Postman collection — `docs/postman/orders-service.postman_collection.json`
35 requests in 6 folders, each with automatic `pm.test` checks; login scripts save `{{token}}`
(admin) and `{{techToken}}` (Karim) as collection variables; `{{password}}` is empty in the file.
2a creates a fresh warranty order and saves `{{newOrderId}}`, which 4b/5a/6c use → those pass on
every run. Only 5f (RS-P2VW6D) and 6a (RS-W5G8DT) change seed orders.
- **Problem solved:** `.gitignore` had `postman/`, which matches ANY folder named postman —
  including `docs/postman/`, so the collection would never have been committed. Fixed by anchoring
  to the repo root: `/postman/` and `/.postman/`.

### Tested (curl, live Neon + Floci)
Errors (no data changed): no token 401; order 9999 404; status "fixed" / extra field / not JSON
→ 400/400/415; skip a step 400; diagnosing → awaiting 400 "Create a quote…"; Ahmed on Karim's order
403; Karim cancels 403; Karim quotes Omar's order 403; quote on in_repair 409; parts −5, labour
2.555 h, diagnosis "x", sneaky `total` → 400 with `field`.
Success on my own test orders only: RS-YG3EVA received → diagnosing (200) → quote 450 + 1.5 h →
**769.50**, exceeds 500 by 269.50 (201) → quote again 409 → staff approval 400 "The customer
approves…"; RS-BV84RN (warranty) → diagnosing → quote 300 + 2 h → **labour 0, total 342** (201).
`notification-queue` went 0 → 4 messages; each parsed with `JSON.parse(JSON.parse(body).Message)`
showed the right from/to status and `changedBy: 1`. 6 new unit tests (quote maths, who may act).
`QUOTE_EXISTS` can't be reached through the API (a quote always moves the order on), so it is
covered by the code path + unique constraint, not a live test.

## 2026-11-27 — Phase 3: Lambdas + API Gateway on Floci

**Built:** `shared/secrets.js` (Secrets Manager → process.env, once per container), `lambda.js` for
the 3 services (serverless-http), `infra/06-lambdas.sh` (zip + create/update, role per Lambda,
`--only` / `--wiring-only`, SQS trigger + schedules for workers once they exist),
`infra/07-api-gateway.sh` (HTTP API, 10 routes, payload 2.0, $default auto-deploy),
`infra/smoke-api.sh`, new checks in `check.sh`, one-line API switch in `frontend/js/config.js`.

**Results:** direct Lambda invokes 4/4 (401 ×3, tracking 404 via Neon + DynamoDB + Turnstile);
through API Gateway: no-token 401, tracking 404, CORS preflight 200; `check.sh` 18/18.

**Problems + fixes / Floci quirks**
- **Handler path:** services `require('../shared/...')`, so the zip keeps `orders-service/` next to
  `shared/` and the handler is `orders-service/lambda.handler` (not `lambda.handler`).
- **Config before app:** portal reads `NOTIFICATION_QUEUE_URL` when its module loads, so `lambda.js`
  requires `./app` only after `await loadConfig()`.
- **AWS_REGION is reserved** in real Lambda env vars → not set (Lambda provides it); the secret's copy
  is skipped because the key already exists.
- **Slow packaging:** copying node_modules on Windows + Floci create took ~12 min; now zipped straight
  from the repo with `tar.exe --exclude` → one service redeploys in ~3 min (`--only`).
- **CLI timeout:** the first `create-function` timed out client-side and the retry said "already
  exists" → `--cli-read-timeout 300`.
- **Git Bash path conversion:** arguments like `/api/orders` became Windows paths → `MSYS_NO_PATHCONV=1`
  in 07 (but NOT where curl writes to /tmp).
- **Invoke URL:** found by testing: `http://localhost:4566/restapis/<id>/$default/_user_request_`;
  the host style `<id>.execute-api.localhost.floci.io:4566` also works (failed once on a cold start).
- Inside a Lambda Floci is `http://localhost.floci.io:4566`.
