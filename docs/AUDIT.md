# CampusOps Nexus — Audit, Fixes and Verification Report

Date: 2026-12-15. Scope: the uploaded `Horizon_Campus_Elite_v1_4` hackathon zip (project
`campusops_work`). The untouched original is kept outside this repository as `_backup_original`.

## 1. Problem statement vs. original implementation

| Requirement | Original state | Final state |
|---|---|---|
| Intake via form, chat or simulated email | Form text only | Form, chat with clarification questions, simulated inbound email inbox |
| Extract type/location/urgency/assets; ask for missing details | Rules existed; unknown room codes accepted; no part mapping | Rules extended (Block/Room parsing, room validation, part mapping); clarification on missing/invalid location |
| AI categorisation, duplicate detection, correlation, summaries | Basic keyword rules; correlation by category+location; template summary | Same deterministic engine, now with related-report lists, preview duplicates, correlation group links and notifications |
| Campus data: buildings, rooms, equipment, staff skills/shifts, inventory, history | Rooms, staff, inventory, incidents. No timetable, no maintenance history, staff duplicated on every start | Rooms (+floor/kind), classes/exams timetable, staff (unique, capacity), inventory (+unit cost), maintenance history auto-written on resolution |
| Assignment by skills, workload, priority, availability | Score in code; workload was a counter that only increased | Live workload from active incidents, capacity limit, skill requirement, shift bonus; assignment by manager/facilities |
| Reassignment when conditions change | Manual assign rejected unavailable staff; nothing else | Marking a technician unavailable auto-reassigns active incidents to the next qualified technician or returns them to the queue; override approval path |
| Bookings: double-booking, affected classes, alternatives | Booking overlap check + alternatives; no classes | Checks bookings **and** the weekly class/exam timetable; returns conflict, affected classes, free alternatives; override approval for out-of-service/busy rooms |
| Parts reservation, blocked when unavailable | Decrement on create; reserve endpoint; blocked on zero stock | Atomic decrement, blocked status, idempotent reserve, purchase approval de-duplicated per incident |
| Approvals: purchase, costly repair, override; constraints revalidated | Purchase approvals only; approval added +1 stock blindly | Three kinds; permission per kind; separation of duties; constraints revalidated before execution; invalid approvals marked `Invalidated` |
| SLA tracking, escalation, notifications | Due time + overdue count | Due time, idempotent escalation job, manager/facilities notifications, `escalated` flag and event log |
| Analytics | Open, resolved, resolution rate, overdue, low stock, utilisation | Adds SLA compliance %, average resolution time, escalations, out-of-stock, shortage list, recurring incidents, category and source breakdown, repair spend |
| Backend RBAC (6 roles), no self-approval | Permission map existed; dashboard returned everything to everyone; any technician could update any incident | Every route checks permissions; dashboard/list/detail scoped by role; technicians only update/reserve their own incidents; self-approval blocked for all roles including admin |
| Persistent DB, fictional data | SQLite, small seed | SQLite with full seed (8 rooms, 5 staff, 5 SKUs, 11 classes, 5 history rows, 2 incidents, approvals) |
| Two disruption scenarios | Seeds only; README described flows that partly did not exist | Seeds + working live flows (see README) |
| Validated transitions, repeated events safe | Transition map; repeats returned errors | Transition map + idempotent repeats (status, approval, reserve, event keys for incident/email/booking) |
| Simulated external integration | Outbox labels only; unused Express/Resend script | Outbox with honest `queued`/`sent`/`failed` status and optional real Resend/webhook delivery |

## 2. Bugs and gaps found

| # | Severity | Finding |
|---|---|---|
| 1 | Critical | Frontend production build failed: missing `@types/react`, `@types/react-dom`, Vite client types; `CampusTwin.tsx` called `controls.dollyIn/dollyOut` which no longer exist in `@types/three` 0.180. |
| 2 | Critical | No logout endpoint/token revocation; tokens stayed valid for 8 h; role changes did not invalidate sessions. |
| 3 | High | Staff seed had no unique key → every backend start inserted 4 more staff rows (database in the zip had 56 rows for 4 people). |
| 4 | High | Seeded demo passwords stored in plaintext; login accepted plaintext fallback. |
| 5 | High | Dashboard exposed all incidents, staff, inventory, approvals and notifications to Student and Technician accounts. |
| 6 | High | A technician could update any incident, not only the ones assigned to them. |
| 7 | High | Approval execution did not revalidate constraints (e.g. approving a purchase for a cancelled incident still added stock). |
| 8 | Medium | Room booking ignored scheduled classes; no timetable data existed; "affected classes" was impossible. |
| 9 | Medium | No reassignment when a technician became unavailable. |
| 10 | Medium | No SLA escalation: only an overdue count, no notification, no persistent escalation state. |
| 11 | Medium | No chat or simulated email intake channel (problem statement requires form/chat/email). |
| 12 | Medium | No costly-repair or override approvals; no repair cost tracking; no maintenance history. |
| 13 | Medium | Analytics missing SLA compliance %, recurring incidents, average resolution time, shortages detail, staff availability. |
| 14 | Medium | Repeated actions (same status, same approval decision) raised errors instead of safe idempotent responses. |
| 15 | Medium | Unused `backend/server.js` + Express/Resend dependencies (separate port, not wired to the app) and committed `node_modules` / Windows `.venv`. |
| 16 | Low | Frontend hard-coded `http://127.0.0.1:8000/api`; stored token never restored on reload; 401 responses did not sign the user out; leaked CORS assumptions. |
| 17 | Low | No input length limits on several fields; `event_key`/text not validated; unknown room codes accepted as locations. |
| 18 | Low | Dead files (`frontend/script.js`, `frontend/style.css`), stale `REDESIGN_NOTES.md`, and a README that claimed features which were not implemented. |

## 3. Work completed (what changed)

Backend rebuilt into modules: `config.py`, `security.py`, `database.py`, `services/intake.py`,
`services/workflows.py`, `services/notifications.py`, `main.py`.

- **Database:** full schema with additive migrations for old DB files; staff de-duplicated and made unique; timetable, maintenance history, chat sessions/messages, email inbox, revoked tokens added; all seed writes idempotent.
- **Auth:** PBKDF2-SHA256 hashing (240k iterations, per-user salt) with in-place upgrade of legacy plaintext; HMAC-SHA256 bearer tokens with `exp`, `jti`, `token_version`; logout revocation table; per-user role-change invalidation; login throttle (8 failures / 5 min); optional `.env` loading.
- **RBAC:** permission map for six roles; scoped dashboard, incident list and incident detail; technician ownership checks; approval permission by kind; separation of duties.
- **Intake:** rule-based extractor extended; room validation; part mapping; unified creation path used by form, chat and inbound email; chat sessions with clarification; idempotent email ingestion inbox.
- **Workflows:** assignment scoring; staff unavailability with automatic reassignment; room availability with affected classes/alternatives; critical incident takes room out of service and resolving restores it; booking checks classes + bookings and returns alternatives; override approval flow for bookings; repairs auto-approve below threshold and require a separate approver above it; purchase and override approvals execute with revalidation; SLA escalation job; analytics.
- **Notifications:** persistent outbox with `queued` → `sent`/`failed`; Resend API and webhook delivery via stdlib `urllib`; idempotent by event key.
- **Frontend:** rebuilt into typed components (`App`, `Onboarding`, `tabs/*`); Vite proxy `/api`; session restore and 401 handling; form/chat/email intake; incident detail actions (status, assign, reserve, repair, override); booking conflict panel with affected classes and alternatives; approvals with disabled state and explanation; Resources availability toggles; Analytics and Activity tabs; accessibility labels, error/notice dismiss buttons, responsive CSS.
- **Removed:** `backend/server.js`, `backend/package.json`, `backend/package-lock.json`, `backend/node_modules`, Windows `.venv`, `frontend/script.js`, `frontend/style.css`, `REDESIGN_NOTES.md`, committed database file.
- **Added:** 33 backend tests, `backend/.env.example`, `frontend/.env.example`, `requirements-dev.txt`, `CONTRIBUTING.md`, `docs/AUDIT.md`, screenshot, rewritten README.

## 4. Mock/static behaviour replaced with real behaviour

| Was simulated / static | Now |
|---|---|
| Notification "delivery" claimed only by a label; separate unused Express/Resend script | Outbox with honest status; real Resend/webhook delivery when configured; `sent` only on provider success |
| Plaintext seeded passwords and non-revocable demo token | PBKDF2 hashes, signed tokens, logout revocation, role-change invalidation |
| Purchase approval "simulated replenishment +1 unit" | Revalidated execution: stock received, reserved for the incident, incident unblocked |
| Assignment workload as static increasing counter | Live count of active assigned incidents; automatic reassignment on unavailability |
| Room availability flag never changed | Critical incidents/manager actions take rooms out of service; resolving restores them; bookings respect it |
| README-only claims of SLA escalation, repair approvals, duplicate-safe repeats | Implemented and covered by tests |
| Hard-coded API URL | Same-origin `/api` via Vite proxy (configurable with `VITE_API_URL`) |
| Stale frontend session ignored on reload | Token restored via `/api/me`, expired sessions cleared automatically |

## 5. Features that need external credentials or services

| Feature | Requirement | Status here |
|---|---|---|
| Real email sending | `RESEND_API_KEY` (+ verified sender in `EMAIL_FROM`; recipient email set on the user or an `@` recipient) | **BLOCKED** — no key available; code path written, unverified against the live Resend API. Outbox works without it. |
| Webhook delivery | `WEBHOOK_URL` reachable from the backend | **BLOCKED** — no endpoint configured; unverified against a real receiver. |
| Production token secret | `CAMPUSOPS_SECRET` | Environment variable supported. No production mode enforces it; without it the app logs a warning and uses the public development fallback. |

## 6. Test report

### Automated — backend (`python -m pytest backend/tests -q`)

Result: **33 passed** in the pre-Phase-12 run (fresh seeded SQLite database per test, no provider keys configured); **34 passed** after the public summary endpoint and its test were added.

| Area | Tests | Result |
|---|---|---|
| Health, idempotent seed (no staff duplication), hashed passwords | 3 | PASS |
| Login, signup, duplicate username, logout revocation, tampered token, missing token | 5 | PASS |
| Role permissions, dashboard scoping, incident list/detail scoping | 4 | PASS |
| Intake preview/extraction, missing location clarification, invalid room rejection, idempotent create, duplicate correlation, critical incident takes room out of service and restores it | 6 | PASS |
| Technician ownership, transition rules, idempotent repeated status, maintenance record | 2 | PASS |
| Assignment of unavailable staff (409), override approval, automatic reassignment on unavailability, idempotent availability change | 2 | PASS |
| Booking conflict with class (affected classes + alternatives), double-booking, adjacent slot, idempotent event key, invalid time range, unavailable room override, override invalidated when slot taken | 3 | PASS |
| Purchase approval execution/reservation, wrong role, idempotent repeat/different decision, self-approval blocked for admin, invalidated when incident cancelled, out-of-stock blocking, repair threshold, blocked-work override | 7 | PASS |
| SLA escalation runs once, notifications queued and never falsely "sent", outbox scoping | 2 | PASS |
| Analytics fields, shortages, recurring incidents, SLA compliance after resolution | 1 | PASS |
| Chat clarification → creation, idempotent completed session, cross-user session protection | 1 | PASS |
| Simulated email ingestion, idempotency, clarification state, inbox | 1 | PASS |
| Admin role management, token invalidation on role change, validation errors | 1 | PASS |

### Automated — frontend

`npm run build` (`tsc -b && vite build`): **PASS** (exit 0; only a >500 kB chunk advisory for Three.js). `npm run typecheck`: PASS.

### Manual browser checks (live app: FastAPI on :8000, Vite dev server proxying `/api`)

| Check | Expected | Actual | Result |
|---|---|---|---|
| Load app, skip intro | Login screen | Login screen shown | PASS |
| Sign in `facilities / facilities123` | Dashboard with seeded data | 2 open requests, incidents #1/#2, stock, pending approval #1, footer “API connected” | PASS |
| Form intake “Water leak from pipe in washroom at Block B Room 201, urgent” | New incident assigned, notification queued | Incident #3 created (Assigned), assigned to Arun Das, `email:queued` | PASS |
| Chat intake “The projector is not working” then “It is in A-103” | Assistant asks for location, then creates incident | Assistant asked for location; incident #4 created at A-103 (Assigned) | PASS |
| Booking A-102 Tue 10:30–11:30 “Study group” | 409 with affected class and alternatives | Error banner, CS102 affected class, 6 free alternatives, override not allowed | PASS |
| Pick alternative C-302 and book | Booking confirmed | “Booking confirmed for C-302…”, row appears in Recent bookings | PASS |
| Approvals as Facilities Admin | Approve/Reject disabled (no permission) | Both disabled; “open incident” available | PASS |
| Sign out, sign in as `procurement`, approve #1 | Approval executed; incident #2 unblocked; part reserved | `Approval #1 approved and executed.`; incident #2 Assigned, `part_reserved=1`, blocked reason cleared, AP-01 qty 0 | PASS |
| Real email delivery through Resend | Provider accepts message, status `sent` | No `RESEND_API_KEY` available | BLOCKED |
| Webhook delivery | Receiver returns 2xx, status `sent` | No `WEBHOOK_URL` available | BLOCKED |
| 3D Campus tab interaction, dark theme, mobile widths | Renders and works | Not exercised during this pass (covered in the Phase 12 pass below) | PASS (Phase 12) |
| Student / Technician browser views | Scoped UI | API-level scope covered by tests; browser view not opened during this pass | NOT TESTED (API PASS) |

## 7. Security audit

| Check | Result |
|---|---|
| Exposed API keys / secrets in repository | None. `.env` files are git-ignored; `.env.example` contains placeholders only. |
| Hard-coded credentials | Demo seed accounts only, documented as fictional; passwords are PBKDF2 hashes in the DB. Must be reset before real use. The seed runs on every start and recreates deleted demo accounts and resets their roles. |
| Password storage | PBKDF2-SHA256, 240,000 iterations, random 16-byte salt, constant-time comparison. Legacy plaintext rows are hashed at startup, but `verify_password` still accepts a non-prefixed plaintext row at runtime; rejecting that fallback is a follow-up. |
| Session handling | HMAC-SHA256 signed token (payload + signature), expiry, `jti` revocation list, `token_version` invalidation on role change, logout endpoint. Dev signing secret fallback logs a warning. |
| Authorization | Every `/api` route except `signup`, `login`, `health` requires a bearer token and a specific permission; reads are scoped by role; technicians restricted to their own incidents; approval requester ≠ approver. |
| Input handling | Pydantic length/pattern/range constraints, SQL parameterised queries, JSON payloads validated when executed, React escapes rendered output. |
| Sensitive data in logs | Request logs contain method, path, status, duration only — no bodies, tokens or passwords. |
| Data exposure | Health endpoint exposes only provider mode (`resend`/`outbox-only`), not keys. Student/Technician dashboards omit staff, inventory, approvals and campus analytics. Outbox filtered for non-privileged roles. |
| CORS | Explicit origins plus a hard-coded localhost/127.0.0.1/`*.agent37.app` regex that is always active. `CORS_ORIGINS` adds origins but does not remove that regex; no production switch exists yet. Dev uses same-origin Vite proxy. |
| Dependencies | Kept minimal (FastAPI, uvicorn, pydantic; React, Three.js, lucide-react). `npm audit` / `pip-audit` were not run in this environment — run them in CI. |
| Unsafe file uploads | None (no upload feature). |

## 8. Additional features implemented

- **Essential:** chat intake with clarification, simulated email inbox, maintenance history, repair/override approvals, SLA escalation notifications, staff/room availability management, session restore and logout revocation, analytics for SLA compliance and recurring incidents.
- **Recommended (implemented):** request-level idempotency keys (`event_key`) across incidents, email and bookings; structured conflict payloads with alternatives; admin user/role management with token invalidation; centralised error handling and toast-style alerts.
- **Deferred (recommended in README):** PostgreSQL migration, optional LLM extraction, email verification/password reset. (Automated frontend tests and the shared login-throttle store are now implemented; see section 12.)


## 9. Final repository layout

```
campusops_work/
├── .gitignore
├── README.md
├── CONTRIBUTING.md
├── backend/
│   ├── app/{main.py, config.py, security.py, database.py, __init__.py}
│   ├── app/services/{intake.py, workflows.py, notifications.py, __init__.py}
│   ├── tests/{conftest.py, test_api.py}
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── .env.example
├── frontend/
│   ├── index.html, package.json, package-lock.json, tsconfig.json, vite.config.ts
│   ├── public/{favicon-96.png, horizon-mark.png}
│   ├── src/{main.tsx, App.tsx, Landing.tsx, CinematicScene.tsx, motion.tsx, Onboarding.tsx, CampusTwin.tsx, api.ts, types.ts, format.ts, styles.css, vite-env.d.ts}
│   ├── src/tabs/{Overview,Incidents,Resources,Bookings,Approvals,Analytics,Activity}.tsx
│   └── .env.example
└── docs/
    ├── AUDIT.md
    └── screenshots/ (landing, auth, dashboard, analytics, campus-3d desktop + mobile, intake, incident-detail, resources, activity)
```

Runtime files (`backend/campusops.db`, `.venv`, `node_modules`, `dist`, `.env`) are ignored by Git.

## 10. Phase 12 — cinematic 3D redesign

**Scope:** visual reimagining of every screen with the same purpose, routes, permissions and workflows.
Token key (`campusops-token`), API helper and all tab logic preserved. Backend workflows unchanged; the only
backend addition is the read-only `GET /api/public/summary` endpoint that feeds real counts and role metadata
to the landing page.

**What changed**

- New design system in `frontend/src/styles.css`: the "Operations Atlas" identity — warm paper (`#f1ece1`), deep ink (`#111c24`), vermilion (`#ff4a1c`), cobalt (`#2547ff`) and lime (`#d8f26b`); Instrument Serif display, Space Grotesk UI, IBM Plex Mono labels; thin ink borders, hard offset shadows, faint paper grid, numbered sections, responsive breakpoints at 1120/980/700/430 px and `prefers-reduced-motion` overrides.
- New original opening sequence (`IntroSequence.tsx`): CSS/SVG sun, word reveal, skyline, counter and progress rule; skip button plus Escape/Enter/Space; scroll lock; curtain lift; `sessionStorage` once-per-session memory; never runs for reduced motion. No video existed in the project, so no clip is reused.
- New public landing page (`Landing.tsx`): layered day/night campus render hero (supplied moodboard images), live hero facts from `GET /api/public/summary`, black ticker, dark interactive-model band with the procedural Three.js maquette (`CinematicScene.tsx`), numbered report → route → resolve steps, workflow cards, the two seeded scenarios from the original README, a visual-reference gallery using the supplied dashboard boards, the live role index, CTA and footer. All names, counts, roles, SLA hours, intake channels and approval kinds come from the project's own README wording or from the live summary endpoint; the error state shows a plain note instead of fallback numbers.
- New read-only endpoint `GET /api/public/summary` (`backend/app/main.py`, covered by `test_public_summary_reports_live_campus_facts`): live counts from SQLite (rooms, buildings, staff, inventory, class slots, availability) plus backend constants (roles with authority labels, intake channels, approval kinds, SLA hours, repair threshold).
- `CinematicScene.tsx` rewritten as a daylight architectural maquette: stone plinth, cream massing blocks with printed facade textures, vermilion dome/track, cobalt pond, trees and dust motes, soft shadows, pointer parallax, offscreen/hidden pause, static frame for reduced motion and an inline isometric SVG fallback when WebGL is unavailable.
- Auth screen rebuilt as a paper layout: the maquette behind editorial copy on the left, a solid paper form card with an ink border and hard shadow on the right, single column on mobile. Sign-in, sign-up and demo-account details unchanged.
- App shell: ink sidebar with numbered navigation and a paper active pill; paper workspace with a faint grid; session restore loader, page/tab transitions, restyled alerts, tabular views, drawer, chat, booking and approval states. Overview uses live metrics, count-up numbers, an SLA readiness ring, priority rows, inventory and approval summaries. Analytics keeps its SVG donuts and animated bars; Resources and Bookings were aligned to the new card/table/panel system.
- 3D Campus tab: palette and lighting reworked for the new identity — cream buildings, ink window grids, vermilion/lime/cobalt roof accents, warm lights and an ink stage; header, toolbar, pins and details drawer restyled; narrow screens pull the camera back. Still lazy-loaded with `React.lazy` + `Suspense`.
- Accessibility: focus-visible outlines, semantic buttons/labels preserved, reduced-motion static frame and instant reveals/counters, light `color-scheme` on form controls.

**Phase 12 verification (live app: FastAPI :8000 + Vite :3000 proxy)**

| Check | Result |
|---|---|
| `npm run build` (`tsc -b && vite build`) | PASS (exit 0; >500 kB chunk advisory from Three.js) |
| Opening sequence: plays once, skips, does not replay on reload, hidden for reduced motion | PASS (fresh session → intro, auto end → no intro; reload → no intro; emulated reduce → no intro) |
| Landing renders with hero renders, maquette, ticker, sections, references, reveals | PASS (desktop 1440×900 and mobile 390×844; no horizontal overflow) |
| Landing → auth → sign in → dashboard; sign out returns to landing, token cleared | PASS |
| Auth sign-up toggle, back-to-home button | PASS (3 fields shown; returns to landing) |
| Navigation across all 8 tabs; cross-tab “open incident” from Approvals opens incident drawer | PASS |
| Incident detail drawer opens/closes and layers above mobile nav | PASS (fixed stacking-context issue in `.tab-stage`) |
| Intake panel opens from “New request”; Form/Chat/Simulated email modes present | PASS |
| Booking conflict UI, stock, staff, room cards, activity log render | PASS |
| 3D Campus tab lazy loads, canvas sized, 7 pin tags, toolbar + drawer positioned | PASS (desktop and mobile; camera pulls back on narrow screens) |
| No horizontal overflow at 500 px across tabs or at 1440 px | PASS (fixed grid min-width on `.panel`) |
| WebGL unavailable → inline isometric SVG maquette fallback (code path in `CinematicScene.tsx`) | Present; not separately exercised in this round |
| `prefers-reduced-motion` → intro skipped, static scene, reveals visible | PASS (verified with emulated reduced motion) |
| Browser console errors | None observed in the inspected pages |
| Screenshots captured | `docs/screenshots/*` (landing, auth, dashboard, analytics, campus-3d desktop + mobile, intake, incident-detail, resources, activity) |
| Supplied moodboard images included | PASS (two campus renders in the hero, two dashboard boards in the reference section; all four serve correctly) |
| Regression: backend tests after adding `/api/public/summary` | PASS (34 passed: all 33 existing workflow tests + new public summary test) |
| Landing facts/roles match the live API (no hard-coded sample data) | PASS (summary fetched from `/api/public/summary`; roles, counts, SLA hours verified in the rendered page) |

## 11. Cinematic UI/UX transformation ("Midnight Atlas")

**Scope:** complete visual redesign of the frontend. Backend, database schema, API
contracts, authentication, role permissions and business logic were not changed.

**What changed**

- **Design system** (`frontend/src/styles.css`, `index.html`): deep charcoal, midnight
  black, burgundy, champagne gold and ivory; Cormorant Garamond display type, Jost UI
  type, IBM Plex Mono labels; glass panels with gold hairlines, cinematic lighting
  gradients, responsive layouts for desktop, tablet and mobile, reduced-motion support.
- **Cinematic introduction** (`IntroSequence.tsx`, `CinematicScene.tsx` variant `intro`):
  golden-hour 3D aerial fly-through of the procedural campus (domed hall with clock
  tower, academic wings, colonnades, ring boulevard, gardens, reflecting pond, trees,
  lamps) with a CampusOps logo reveal. Skip button, Escape/Enter/Space, 7.2 s duration,
  once per browser session, skipped for reduced motion.
- **Interactive 3D campus** (`CampusTwin.tsx`): detailed campus with surroundings,
  building selection by click, pin label or Explore menu, smooth camera flights,
  live incident markers and beacons, day/dusk/night and clear/rain/fog environments,
  orbit/pan/zoom/reset/auto-rotate and fullscreen controls.
- **Landing and sign-in** (`Landing.tsx`, `Onboarding.tsx`): new editorial hero,
  live API facts, interactive model band, workflow bento, scenarios, reference gallery
  and role index; glass sign-in card over the live 3D campus.
- **Application shell** (`App.tsx`): eleven workspaces — Operations Dashboard,
  3D Campus, Incident Management, AI Issue Intake, Staff & Technicians, Room Booking,
  Inventory & Facilities, Approvals, Notifications & Activity, Analytics, and
  Administration & Settings — with live clock, pending counters and role badge.
- **Pages:** dashboard hero, animated SVG incident sparkline and command shortcuts;
  dedicated AI Issue Intake page (shared `IntakePanel` used by Incidents too);
  restyled incident table and detail drawer; shared intake/correlation groups;
  staff roster with live workload; inventory and room status register; booking
  conflict panels with alternatives; approval cards; analytics signal board;
  notification outbox, inbox and audit log; Administration page using the existing
  `GET/PATCH /api/admin/users`, `POST /api/sla/run` and `GET /api/public/summary`
  endpoints for role management, SLA job and session/integration status.
- **Motion:** reveal-on-scroll, count-up metrics, animated charts, sparkline draw,
  tab and drawer transitions, hover micro-interactions, skeleton/boot loader.

**Verification (live app: FastAPI :8000 + Vite :3000 proxy, browser session)**

| Check | Result |
|---|---|
| `npm run build` (`tsc -b && vite build`) | PASS (exit 0; >500 kB chunk advisory for Three.js) |
| Intro sequence: 3D fly-through, logo reveal, Skip button | PASS (rendered and captured) |
| Landing page after intro, live facts | PASS |
| Sign in as `facilities / facilities123` → dashboard | PASS |
| 3D Campus: renders, building pins, Day/Dusk/Night and Clear/Rain/Fog toggles | PASS (Night + Rain captured) |
| All eleven workspace tabs render with no error alert | PASS |
| Intake form: “Water leak from pipe in washroom at Block B Room 201, urgent” | PASS — incident created, correlated with #3, assigned to Suresh Babu, notifications queued |
| Mobile-width layout (bottom navigation, stacked cards) | Observed at narrow browser width; pin labels collapse to the selected building |
| Backend tests | Not rerun in this round; no backend files changed |

## 12. P1 improvements restored on the authoritative `main` baseline (2026-12-19)

**Baseline:** GitHub `main` at `a4535be` (Midnight Atlas cinematic redesign). The earlier local
`master` commit `4155227` was not merged, rebased or recovered. The P1 work that was missing from
`main` was reapplied on top of it, without changing the redesign, API contracts or permissions.

### 12.1 Missing P1 functionality found on `main`

- No shared login throttle: `security.py` still used an in-process dictionary, so separate workers
  did not share limits and there was no per-client (password-spray) limit.
- No Playwright configuration, helpers or E2E specs; no `@playwright/test` dependency or scripts.
- `Landing.tsx` and `Onboarding.tsx` imported `CinematicScene` eagerly instead of lazy-loading it.
- `Intake.tsx` cleared the extracted-field preview after submit (the P1 flow keeps it visible).
- `set_room_availability` in `services/workflows.py` updated rooms with `WHERE id=?` while passing
  the room `code`, so taking a room out of service did not persist.
- `frontend/public/` (favicon, horizon mark and `images/`) was absent from `main` but still
  referenced by the UI and the docs; the assets were restored from the verified P1 tree.

### 12.2 Implemented

| Area | Change |
|---|---|
| Shared throttle | New `backend/app/throttle.py`: SQLite `login_throttle` table shared by all workers, automatic pruning and row cap, memory fallback on storage outage, per-client+username (8 / 5 min) and per-client (40 / 5 min) limits. `config.py` adds the `CAMPUSOPS_THROTTLE_*` settings. `security.py` delegates to the throttle and adds the client key. `main.py` wires both keys and equalises login timing for unknown usernames. |
| Throttle tests | New `backend/tests/test_throttle.py`: shared store, username limit, client spray limit, expiry/pruning, successful-sign-in clearing, concurrent failures, second-process visibility, storage-outage fallback, account-enumeration parity and table cap. `conftest.py` resets counters per test. |
| Playwright E2E | New `frontend/playwright.config.ts` (isolated backend on port 8011 with `/tmp/campusops-e2e.db` and Vite on port 5180) and 12 specs under `frontend/e2e/` plus `helpers.ts`. `package.json` adds the E2E scripts and `@playwright/test`; `package-lock.json` updated; `.gitignore` ignores Playwright output. |
| Frontend fixes | Lazy-load `IntroSequence` from `App.tsx` so Three.js is not in the entry bundle, with lazy `CinematicScene` in `Landing.tsx` and `Onboarding.tsx`; intake preview kept after submit; responsive/layout CSS fixes in `styles.css`; restored `frontend/public/` assets. |
| Backend fix | `set_room_availability` now updates `WHERE code=?`, covered by an API test for the successful path and by the inventory E2E flow. |
| Docs | `backend/.env.example` documents the throttle settings; `README.md` and this file updated; `docs/DEPLOYMENT.md` added and corrected so it does not claim security hardening that is not implemented. |

### 12.3 Verification

| Check | Result |
|---|---|
| Backend tests (`python3 -m pytest backend/tests -q`) | **45 passed** (35 API + 10 throttle); new API test covers the successful room availability update by code, persistence and role rejection |
| Frontend type-check (`npm run typecheck`) | exit 0 |
| Production build (`npm run build`) | exit 0, no warnings; entry JS 345.08 kB (gzip 101.09 kB), separate Three.js chunk 496.46 kB (gzip 124.57 kB), IntroSequence 2.85 kB, CinematicScene 17.91 kB, CampusTwin 46.74 kB |
| Playwright E2E (`npm run test:e2e`) | 27 passed in 33.9m (isolated throwaway database); per-test timeout 300s and action timeout 120s for slow headless software WebGL, assertions unchanged |
| Secret scan of the working tree | No credentials found; only `.env.example` placeholder files are tracked |

Note: the old local commit also contained pre-existing security-hardening changes (production
environment switch, security headers, stricter email validation, seed persistence, plaintext
password rejection). They are outside the two original P1 tasks and are not part of this restore.
`docs/DEPLOYMENT.md` now states that these protections, including `CAMPUSOPS_ENV`,
`CORS_ORIGIN_REGEX`, HSTS, mandatory production secrets and one-time demo seeding, are not
implemented in the current application.

