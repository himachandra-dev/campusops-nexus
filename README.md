# CampusOps Nexus

An intelligent campus operations platform for complaints, facilities, rooms, stock, staff, and approvals.

## Features

- Natural-language incident intake (form, chat, simulated email) with clarification.
- Deterministic extraction of type, location, urgency, and assets; duplicate detection and correlation.
- Role-based access for six roles; scoped dashboards and incident views.
- Staff assignment by skills, workload, priority, and availability; auto-reassignment on unavailability.
- Room bookings with class/exam timetable conflicts, alternatives, and override approvals.
- Atomic stock reservation; blocked status and purchase approvals when stock is short.
- Three approval kinds (purchase, repair, override) with constraint revalidation and no self-approval.
- SLA tracking, escalation, and targeted notifications.
- Analytics: open/resolved, SLA compliance, overdue, escalations, resolution time, stock shortages, staff utilisation.
- Persistent SQLite database with additive migrations and idempotent seed data.
- Simulated email and webhook outbox, with optional real delivery (Resend / webhook).

## Tech stack

- Backend: Python 3.10+, FastAPI, Pydantic v2, SQLite (stdlib `sqlite3`).
- Frontend: React 19, TypeScript (strict), Vite 8, lucide-react, Three.js.
- Tests: pytest + FastAPI TestClient (45 tests), Playwright E2E.

## Run locally

Prerequisites: Python 3.10+ and Node.js 20+.

Backend:

```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate    Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env          # set CAMPUSOPS_SECRET
python -m uvicorn app.main:app --reload --port 8000
```

Frontend:

```bash
cd frontend
npm install
npm run dev
```

App: `http://localhost:5174` (Vite proxies `/api` to `http://127.0.0.1:8000`).

## Demo accounts

| Username | Password | Role |
|---|---|---|
| `student` | `student123` | Student / Faculty |
| `tech` | `tech123` | Technician |
| `manager` | `manager123` | Department Manager |
| `facilities` | `facilities123` | Facilities Administrator |
| `procurement` | `procurement123` | Procurement Approver |
| `admin` | `admin123` | System Administrator |

## Configuration

See `backend/.env.example` and `frontend/.env.example`. Key variables: `CAMPUSOPS_SECRET`, `CAMPUSOPS_DB`, `RESEND_API_KEY`, `WEBHOOK_URL`, `VITE_API_URL`.

## Tests

```bash
# Backend
pip install -r backend/requirements-dev.txt
python -m pytest backend/tests -q

# Frontend
cd frontend && npm install && npm run build
```

## Repository structure

```
backend/     FastAPI app, services, tests
frontend/    React app, E2E tests
```

## License

No license selected yet. See [CONTRIBUTING.md](CONTRIBUTING.md).
