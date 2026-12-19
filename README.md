# CampusOps Nexus — Horizon Campus

**An intelligent campus operations platform for complaints, facilities, rooms, stock, staff and approvals.**

CampusOps Nexus turns natural-language problem reports into tracked workflows. It links related
incidents, assigns the right technician, checks room and stock availability, routes purchases,
costly repairs and overrides through approvers, tracks SLAs and shows administrators one live view
of the campus.

The repository started as a hackathon prototype ("Horizon Campus") with a large visual shell but
many gaps against the problem statement. This version is the working application: the backend was
rebuilt into auditable modules, broken features were fixed, missing workflows were implemented,
and the frontend was rebuilt on top of the same visual identity.

![CampusOps Nexus dashboard](docs/screenshots/dashboard-desktop.png)

> Running app, desktop layout. The campus dataset is fictional.

---

## Visual design and experience

> **Cinematic redesign.** The interface now uses the **"Midnight Atlas"** identity — deep charcoal and midnight black, burgundy, champagne gold and ivory, with Cormorant Garamond display type, Jost UI type and IBM Plex Mono labels. The opening sequence is a golden-hour 3D aerial fly-through of the procedural campus with a logo reveal (skippable, once per session, skipped for reduced motion). The 3D Campus tab adds day/dusk/night and clear/rain/fog environments, building selection with camera flights and live incident markers. All eleven workspaces share one design system: Operations Dashboard, 3D Campus, Incident Management, AI Issue Intake, Staff & Technicians, Room Booking, Inventory & Facilities, Approvals, Notifications & Activity, Analytics, and Administration & Settings. Backend, API contracts, permissions and business logic are unchanged. See `docs/AUDIT.md` section 11.

The earlier **"Operations Atlas"** identity — **warm paper, deep ink, vermilion, cobalt and
lime** — designed as an architectural operations manual rather than a generic dashboard. Instrument Serif
sets the display type, Space Grotesk the working UI and IBM Plex Mono the labels, counters and data tags.
Thin ink rules, hard offset shadows and a faint paper grid hold the system together.

No copyrighted characters, logos, artwork, music or other assets are used. The four moodboard images supplied
for this round are included as architectural renders and design-reference boards; every other visual is
procedural or code-drawn.

- **Opening sequence** (`src/IntroSequence.tsx`): an original ~3-second CSS/SVG opening — vermilion sun, a
  HORIZON / CAMPUS typographic reveal, campus skyline, counter and progress rule — with a skip button,
  Escape/Enter/Space support and a curtain lift into the landing page. It is saved in `sessionStorage` and
  plays once per browser session, never on in-app navigation, and is skipped entirely for reduced motion.
  The original project had no video file; its intro was a procedural Three.js fly-through, so this new
  sequence is original work, not a reused clip.
- **Landing page** (`src/Landing.tsx`): full-height editorial hero with the supplied day/night campus renders
  in a layered figure composition; live hero facts from `GET /api/public/summary`; a black ticker; a dark
  interactive-model band showing the procedural Three.js maquette (`src/CinematicScene.tsx`); numbered
  sections for report → route → resolve; workflow cards; the two seeded scenarios; a visual-reference gallery
  with the supplied dashboard moodboards; the live role index and a closing CTA.
  Counts, roles and authority labels, SLA hours, intake channels and approval kinds come from
  `GET /api/public/summary` — the page holds no made-up names or sample data.
- **Sign-in / sign-up** (`src/Onboarding.tsx`): paper layout with the live maquette behind editorial copy on
  the left and a solid paper form card with an ink border and hard shadow on the right (one column on
  mobile). The landing page stays public.
- **Operations console** (`src/App.tsx`, `src/tabs/*`): ink sidebar with numbered entries and a paper active
  pill; paper workspace with a faint grid; serif section headings and mono micro-labels. Overview combines
  live metrics, an SLA readiness ring, priority incidents, inventory and approval summaries. Incidents,
  intake (form/chat/simulated email), the detail drawer with state controls and audit blocks, bookings,
  approvals, staff/room/stock resources, analytics (SVG donuts + bars) and activity use the same system.
- **3D Campus tab** (`src/CampusTwin.tsx`): architectural campus on an ink stage — cream massing buildings
  with ink window grids, vermilion/lime/cobalt roof accents, warm lighting, orbit/zoom, building selection,
  pins and a details drawer. Live incident counts and interactions are unchanged; it stays **lazy-loaded**.
- **Motion** (`src/motion.tsx`): IntersectionObserver reveals, count-up numbers, animated charts and tab
  transitions, with full `prefers-reduced-motion` support (static WebGL frame, no reveals/counters).
- **Fallbacks and performance**: the intro scene is CSS/SVG only, the maquette pauses offscreen or when the
  tab is hidden and swaps to an inline isometric SVG when WebGL is unavailable. Layouts work from 360 px
  phones to wide desktops; the sidebar becomes a scrollable bottom navigation bar on small screens.

### Screenshots

| Desktop | Mobile |
|---|---|
| ![Landing desktop](docs/screenshots/landing-desktop.png) | ![Landing mobile](docs/screenshots/landing.png) |
| ![Auth desktop](docs/screenshots/auth-desktop.png) | ![Auth mobile](docs/screenshots/auth.png) |
| ![Dashboard desktop](docs/screenshots/dashboard-desktop.png) | ![Dashboard mobile](docs/screenshots/dashboard.png) |
| ![Analytics desktop](docs/screenshots/analytics-desktop.png) | ![Analytics mobile](docs/screenshots/analytics.png) |
| ![3D campus desktop](docs/screenshots/campus-3d-desktop.png) | ![3D campus mobile](docs/screenshots/campus-3d.png) |

More captures: [intake form](docs/screenshots/intake.png), [incident drawer](docs/screenshots/incident-detail.png),
[resources](docs/screenshots/resources.png), [activity log](docs/screenshots/activity.png).

---

## Problem statement

Colleges handle maintenance complaints, room bookings, equipment, inventory, staff and incidents
across disconnected systems. That causes duplicate requests, wrong assignments, scheduling
conflicts, shortages and delays. One issue (for example an electrical failure) can affect
classrooms, exams, technicians, spare parts and notifications.

**Goal:** intake natural-language reports, turn them into actionable workflows, link related
incidents, coordinate staff and resources, resolve conflicts and give administrators a unified view.

## What the app does

| Requirement | How it is implemented |
|---|---|
| Intake: form, chat or simulated email | Form (`POST /api/incidents`), chat assistant with clarification questions (`/api/chat/sessions`), simulated inbound email inbox (`/api/integrations/inbound-email`). |
| Extract issue type, location, urgency, assets; ask for missing details | Deterministic rule-based extractor (`app/services/intake.py`). Missing or unknown location returns a clarification request before anything is created. |
| Duplicate detection & correlation | Preview lists possible related incidents; creation links to an active incident with the same category and location (shared `correlation_group`) and emits a webhook notification. |
| Incident summaries | Generated from extracted fields + description; shown on the dashboard and in detail view. |
| Campus data | Rooms (8), weekly classes/exams (11), staff with skills/shifts/capacity (5), inventory (5 SKUs), users, incidents, bookings, approvals, maintenance history. |
| Assignment by skills, workload, priority, availability | Deterministic scoring (`recommend_staff`): skill match, availability flag, shift bonus, live workload and capacity. |
| Reassignment when conditions change | Marking a technician unavailable automatically reassigns their active incidents to the next best technician, or returns them to the unassigned queue. |
| Room bookings: double-booking, affected classes, alternatives | Booking checks overlaps with confirmed bookings **and** the class/exam timetable. Conflicts return the conflicting booking, affected classes and free alternative rooms. |
| Parts reservation; blocked when stock unavailable | Stock is decremented atomically on creation/reservation. Zero stock sets status **Blocked** and opens a Purchase approval. |
| Approvals: purchases, costly repairs, overrides; constraints revalidated | Three approval kinds. Before executing an approval the backend revalidates the original constraints (incident still active, stock still short, slot still free, staff still unavailable). If constraints changed, the approval is marked **Invalidated** and nothing executes. |
| No self-approval | The requester can never approve their own request, including System Administrators. |
| SLA tracking, escalation, targeted notifications | Per-urgency due times (Critical 1h, High 4h, Medium 24h, Low 72h). Overdue escalations run once per incident and notify manager + facilities. Notifications are targeted by role/recipient. |
| Analytics | Open/resolved, resolution rate, SLA compliance %, overdue, escalations, average resolution time, stock shortages, staff utilisation, repair spend, recurring incidents, category and intake-channel counts. |
| Role-based access (6 roles) | Enforced on the server for every route. Dashboard data is scoped: students see only their own requests, technicians only their assigned incidents, managers and above see the campus view. |
| Persistent database | SQLite; schema, additive migration for old database files, and idempotent seed in `app/database.py`. |
| Disruption scenarios | Seeded: exam-hall electrical fault with room A-101 out of service; library Wi-Fi outage with zero-stock access point. Plus live flows for technician unavailability and bulk Wi-Fi reports. |
| Validated state transitions, safe repeats | Explicit transition map. Repeating the same status, approval decision, reservation or email event key is a safe idempotent replay; conflicting repeats return 409. |
| Simulated external integration | Email and webhook outbox in SQLite, with optional real delivery through Resend / a webhook URL. |
| AI where it adds value; deterministic rules for permissions, stock, scheduling | Intake extraction and summary generation use transparent NLP rules. Permissions, stock, booking and approval decisions are pure deterministic code. |

### Approval rules

| Kind | Who may request | Who may approve | Constraint revalidated before execution |
|---|---|---|---|
| Purchase | Incident creator / facilities / admin | Procurement Approver, System Admin | Incident still active, part still not reserved, stock still short; approved stock is received and reserved for the incident. |
| Repair (≥ ₹3,000 by default) | Manager, Facilities Admin, System Admin | A different Manager / Facilities Admin / System Admin | Incident still active. Smaller repairs are auto-approved and recorded. |
| Override | Manager, Facilities Admin, System Admin | A different Manager / Facilities Admin / System Admin | Incident still blocked / technician still unavailable / room slot still free of bookings and classes. |

### Role matrix

| Capability | Student / Faculty | Technician | Dept. Manager | Facilities Admin | Procurement Approver | System Admin |
|---|:--:|:--:|:--:|:--:|:--:|:--:|
| See own requests | ✓ | — | — | — | — | ✓ |
| See assigned incidents | — | ✓ | — | — | — | ✓ |
| See all incidents / analytics | — | — | ✓ | ✓ | ✓ | ✓ |
| Create incident (form / chat / email) | ✓ | — | ✓ | ✓ | — | ✓ |
| Update incident status | — | own only | ✓ | ✓ | — | ✓ |
| Assign technician | — | — | ✓ | ✓ | — | ✓ |
| Reserve parts | — | own only | — | ✓ | — | ✓ |
| Request repair / override | — | — | ✓ | ✓ | — | ✓ |
| Approve Purchase | — | — | — | — | ✓ | ✓ |
| Approve Repair / Override | — | — | ✓ | ✓ | — | ✓ |
| Create room booking | ✓ | — | ✓ | ✓ | — | ✓ |
| Manage staff & room availability | — | — | ✓ | ✓ | — | ✓ |
| Run SLA escalation, view event log | — | — | ✓ | ✓ | ✓ | ✓ |
| Manage users & roles | — | — | — | — | — | ✓ |

“Requested by” and “approved by” must always be different accounts.

---

## Technology stack

- **Backend:** Python 3.10+, FastAPI, Pydantic v2, SQLite (standard library `sqlite3`), stdlib `urllib` for outbound email/webhook.
- **Frontend:** React 19, TypeScript (strict), Vite 8, lucide-react icons, Three.js (procedural 3D campus twin).
- **Tests:** pytest + FastAPI TestClient (35 API tests + 10 shared login-throttle tests) + Playwright E2E (12 specs).
- **Optional integrations:** Resend (email), generic webhook.

## Architecture

```
campusops_work/
├── backend/
│   ├── app/
│   │   ├── main.py              FastAPI routes, auth dependencies, RBAC permission map
│   │   ├── config.py            env/.env configuration
│   │   ├── security.py          PBKDF2 hashing, HMAC bearer tokens, revocation, login throttle hooks
│   │   ├── throttle.py          shared SQLite login throttle with memory fallback
│   │   ├── database.py          schema, additive migrations, idempotent seed data
│   │   └── services/
│   │       ├── intake.py        rule-based extraction, part mapping, SLA due times
│   │       ├── workflows.py     incidents, assignment, bookings, stock, approvals, SLA, analytics, chat/email
│   │       └── notifications.py persistent outbox + optional Resend/webhook delivery
│   ├── tests/                   pytest suite (fresh DB per test)
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── .env.example
├── frontend/
│   ├── src/
│   │   ├── App.tsx              landing/auth/app views, shell, session restore, tabs, alerts
│   │   ├── Landing.tsx          public landing page; content from project docs + /api/public/summary
│   │   ├── CinematicScene.tsx   procedural Three.js campus maquette + inline SVG fallback
│   │   ├── IntroSequence.tsx    lazy cinematic opening sequence (once per session, skippable)
│   │   ├── motion.tsx           reveal-on-scroll, count-up, reduced-motion hook
│   │   ├── Onboarding.tsx       sign-in / sign-up screen
│   │   ├── CampusTwin.tsx       Three.js campus digital twin (lazy-loaded)
│   │   ├── api.ts               fetch wrapper, bearer token, error normalisation
│   │   ├── types.ts             shared types, transition map
│   │   ├── styles.css           design system: tokens, landing, auth, app, twin, responsive, reduced motion
│   │   └── tabs/                Overview, Incidents, Resources, Bookings, Approvals, Analytics, Activity
│   ├── e2e/                     Playwright end-to-end specs and helpers
│   ├── playwright.config.ts     starts an isolated backend (port 8011) and Vite server (port 5180)
│   ├── public/                  favicon, horizon mark and public/images/ renders
│   ├── vite.config.ts           dev proxy /api -> http://127.0.0.1:8000
│   └── .env.example
├── docs/
│   ├── AUDIT.md                 audit report, bugs found/fixed, test and security notes
│   ├── DEPLOYMENT.md            production deployment guide
│   └── screenshots/             landing, auth, dashboard, analytics, 3D twin, intake, detail, resources, activity
├── CONTRIBUTING.md
└── README.md
```

Request flow: browser → React UI → `/api/*` (Vite proxy in dev) → FastAPI route → `require()` permission check → `services/workflows.py` → SQLite → notification outbox (queued or delivered) → JSON response.

## Seeded demo accounts

All accounts are fictional. Passwords are stored as PBKDF2-SHA256 hashes; the values below are only
used to seed a fresh database.

| Username | Password | Role |
|---|---|---|
| `student` | `student123` | Student / Faculty (reported the library Wi-Fi incident) |
| `tech` | `tech123` | Technician — Ravi Kumar (assigned to the A-101 fault) |
| `manager` | `manager123` | Department Manager |
| `facilities` | `facilities123` | Facilities Administrator |
| `procurement` | `procurement123` | Procurement Approver |
| `admin` | `admin123` | System Administrator |

New self-service sign-ups always receive the Student / Faculty role. Privileged roles can only be
changed by a System Administrator (`PATCH /api/admin/users/{username}`).

## Run locally

### Prerequisites
- Python 3.10+ and Node.js 20+ with npm.

### 1. Backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env                 # then set CAMPUSOPS_SECRET
python -m uvicorn app.main:app --reload --port 8000
```
- API: http://127.0.0.1:8000
- Swagger docs: http://127.0.0.1:8000/docs
- The SQLite database `backend/campusops.db` is created and seeded on first start.

### 2. Frontend
```bash
cd frontend
npm install
npm run dev
```
- App: http://localhost:5174 (Vite proxies `/api` to `http://127.0.0.1:8000`).
- If port 5174 is busy, pass another port, for example `npm run dev -- --port 3000`.

### 3. Sign in
Use any seeded account above, for example `facilities / facilities123`.

## Configuration

Backend (environment variables or `backend/.env`, see `backend/.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `CAMPUSOPS_SECRET` | dev fallback with warning | HMAC key for session tokens. Set a long random value before sharing the app. |
| `CAMPUSOPS_DB` | `backend/campusops.db` | SQLite file path. |
| `CAMPUSOPS_TOKEN_TTL` | `28800` (8h) | Token lifetime in seconds. |
| `CAMPUSOPS_THROTTLE_BACKEND` | `database` | Shared login-throttle store: `database` (all workers share counters) or `memory` (single process only). |
| `CAMPUSOPS_THROTTLE_WINDOW` | `300` | Login-throttle window in seconds. |
| `CAMPUSOPS_THROTTLE_MAX_FAILURES` | `8` | Max failed sign-ins per client IP and username within the window. |
| `CAMPUSOPS_THROTTLE_MAX_CLIENT_FAILURES` | `40` | Max failed sign-ins per client IP within the window. |
| `REPAIR_APPROVAL_THRESHOLD` | `3000` | Repairs at or above this cost need a second approver. |
| `RESEND_API_KEY` | empty | When set, email notifications are sent through Resend. |
| `EMAIL_FROM` | `Horizon Campus <onboarding@resend.dev>` | Sender for Resend. |
| `RESEND_API_URL` | `https://api.resend.com/emails` | Override for tests/proxies. |
| `WEBHOOK_URL` | empty | When set, webhook notifications are POSTed as JSON. |
| `CORS_ORIGINS` | localhost 5173/5174 | Extra allowed browser origins. The hard-coded localhost, 127.0.0.1 and `*.agent37.app` regex is always enabled; no production switch disables it. |

Frontend (`frontend/.env`, see `frontend/.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `VITE_API_URL` | `/api` | API base URL for production builds served from another origin. |
| `VITE_API_PROXY_TARGET` | `http://127.0.0.1:8000` | Backend target for the Vite dev proxy. |

### Email and webhook delivery — what is real and what is not

- Every notification is written to SQLite first with status `queued`.
- **Email:** if `RESEND_API_KEY` is set and the recipient has an email address on file (`users.email` or a raw `@` address such as an inbound email sender), the backend calls the Resend API. Status becomes `sent` only when Resend accepts the message; otherwise `failed` with the error is stored. Without a key, rows stay `queued` — the UI labels this “Queued (not sent)”. The Activity tab shows which provider is active.
- **Webhook:** if `WEBHOOK_URL` is set, each webhook notification is POSTed as JSON; otherwise it stays `queued`.
- Seeded users have no email address by default, so real email delivery needs an address set by an administrator (`PATCH /api/admin/users/{username}` with `{"email": "..."}`) or an inbound email sender address.

## Try the disruption scenarios

1. **Classroom unavailable before an exam (seeded).** Sign in as `facilities`. Incident #1 is a
   Critical electrical fault in A-101 (room out of service, CS201 mid-term exam scheduled in it).
   Open it → move to Resolved → the room returns to service and the affected class list is shown
   while it is out. Create a new critical report, e.g. *“Sparks from the projector in A-103 before
   the exam”* — the response includes affected classes and alternative rooms.
2. **Technician unavailable.** Resources → “Mark unavailable” for Ravi Kumar. Incident #1 is
   automatically reassigned to the next qualified available technician and notifications are queued.
   Trying to assign an unavailable technician from incident details returns 409; use “Request
   override approval”, then approve it as `manager`.
3. **Wi-Fi outage reported by many users + critical part out of stock.** Sign in as `student` and
   send *“Wi-Fi is down in the library, cannot connect”* (form, chat or simulated email). The report
   is correlated with incident #2 (`library-wifi-cluster`), status is Blocked because AP-01 has zero
   stock, and a Purchase approval is requested. Sign in as `procurement` → Approvals → approve it:
   stock is received and immediately reserved, and incident #2 moves to Assigned.
4. **Booking conflict.** Bookings → choose A-102 for a Tuesday 10:30–11:30 slot. The server rejects
   it, lists the affected CS102 class and offers free alternative rooms; pick an alternative
   (for example C-302) to book successfully. Booking A-101 for a free slot offers an override
   approval because the room is out of service.

## Testing

```bash
# Backend (from campusops-nexus)
python -m venv .venv && source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt
python -m pytest backend/tests -q

# Frontend type-check + production build
cd frontend && npm install && npm run build

# Playwright E2E (from frontend; starts its own isolated backend and Vite server)
npm run test:e2e
```

Latest local results: **45 passed** (pytest: 35 API + 10 throttle), frontend `npm run typecheck`
and `npm run build` exit 0 with no warnings (entry JS about 345 kB, separate Three.js chunk
about 496 kB), and **27 Playwright tests passed**.
Details are in [docs/AUDIT.md](docs/AUDIT.md); deployment notes and remaining gaps are in
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## API overview

Full interactive documentation: `/docs` (Swagger UI) and `/openapi.json`.

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/me` |
| Health & reads | `GET /api/health`, `GET /api/dashboard`, `GET /api/analytics`, `GET /api/incidents`, `GET /api/incidents/{id}`, `GET /api/rooms`, `GET /api/rooms/{code}/impact`, `GET /api/meta/sla` |
| Intake | `POST /api/intake/preview`, `POST /api/incidents`, `POST /api/chat/sessions`, `GET /api/chat/sessions/{id}`, `POST /api/chat/sessions/{id}/messages`, `POST /api/integrations/inbound-email`, `GET /api/inbox` |
| Incident operations | `PATCH /api/incidents/{id}/status`, `POST /api/incidents/{id}/assign`, `POST /api/incidents/{id}/reserve-part`, `POST /api/incidents/{id}/repair-quote`, `POST /api/incidents/{id}/override` |
| Rooms, staff, bookings | `POST /api/rooms/{code}/availability`, `PUT /api/staff/{id}/availability`, `POST /api/bookings` |
| Approvals | `POST /api/approvals/{id}` |
| SLA, admin, integrations | `POST /api/sla/run`, `GET /api/admin/users`, `PATCH /api/admin/users/{username}`, `GET /api/integrations/outbox`, `GET /api/events` |

Errors use standard HTTP codes with a JSON `detail` (string or structured object, for example a
booking conflict with `alternatives` and `affected_classes`). `event_key` on incident creation,
inbound email and bookings makes retries safe.

## Known limitations

- **Intake is rule-based, not an LLM.** Extraction and summaries are deterministic keyword/pattern
  rules. A hosted LLM can be added inside `services/intake.py` without moving permissions, stock or
  scheduling decisions into the model.
- **Email/webhook need credentials.** Without `RESEND_API_KEY` / `WEBHOOK_URL` notifications stay
  queued in the database. Real delivery was not tested here (no provider key available); the
  delivery code paths are marked BLOCKED in `docs/AUDIT.md`.
- **Seed demo passwords are public by design.** They are hashed in the database, but the demo
  account passwords are listed in this README. Change them before any real deployment. The seed
  loop runs on every start: it recreates deleted demo accounts with the published passwords and
  resets their role and name, so deleting a seeded account does not persist. A one-time seed fix
  is a follow-up change. There is no password reset, email verification, refresh-token rotation
  or server-side session listing; logout revokes the individual token, and role changes revoke
  all tokens of that user.
- **Login throttling is shared** through the `login_throttle` SQLite table (8 failures per 5
  minutes per username+client, plus 40 per client across usernames), so all workers on the same
  database honour the same limits. Use `CAMPUSOPS_THROTTLE_BACKEND=memory` only for
  single-process tests or demos; for multi-instance deployments, point all instances at the
  same database or use Redis.
- **SQLite** is fine for a single-instance demo; use PostgreSQL for concurrent production load.
- **3D campus** is a procedural Three.js model, not a survey-accurate digital twin.
- **Frontend E2E suite**: `npm run test:e2e` runs 12 Playwright specs (landing/sign-in, role
  navigation, dashboard, incidents, AI intake, staff, bookings/conflicts, inventory, approvals,
  notifications/analytics, administration permissions, 3D campus and responsive smoke tests at
  1920×1080, 1366×768, 768×1024 and 390×844) against a throwaway SQLite database. The entry
  JS bundle is about 345 kB; Three.js loads in a separate chunk from the intro, landing scene
  and 3D Campus tab.
- **Google Fonts** are loaded from a CDN in `styles.css`; offline use falls back to system fonts.

## Recommended next steps

**A. Essential before a real deployment**
- Implement the security follow-up: production mode with a required secret and disabled development CORS defaults, API security headers, stricter email validation, one-time demo seeding and rejection of plaintext password rows.
- Reset seeded demo passwords, add password reset and email verification.
- Set `CAMPUSOPS_SECRET` and serve both apps behind HTTPS with a strict `CORS_ORIGINS` list. Until production mode exists, keep the proxy locked down.
- Configure `RESEND_API_KEY` (and a verified sending domain) and a real `WEBHOOK_URL`, then test delivery end to end.

**B. Recommended**
- Keep the Playwright suite green in CI; it runs against a throwaway database with seeded demo accounts.
- Move to PostgreSQL + Alembic migrations and add structured audit logging of actor IPs.
- Optional LLM extraction behind a feature flag with the deterministic parser as fallback/validator.
- Add pagination and server-side filtering to lists as data grows.

**C. Optional / future scope**
- Timetable integration for automatic class rescheduling when a room goes out of service.
- WebSocket/SSE live updates instead of refresh-button polling.
- Multi-campus tenancy and SSO (SAML/OIDC).

## License

No license has been selected yet. A license must be approved by the repository owner before
publishing; third-party assets (icons, fonts, Three.js) keep their own licenses. See
[CONTRIBUTING.md](CONTRIBUTING.md).

## Contributors and acknowledgements

- Built from the hackathon prototype “Horizon Campus / CampusOps Nexus”.
- UI icons by [lucide-react](https://lucide.dev); 3D rendering by [Three.js](https://threejs.org);
  fonts DM Sans and Manrope via Google Fonts.
