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
