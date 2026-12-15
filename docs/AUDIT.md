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
