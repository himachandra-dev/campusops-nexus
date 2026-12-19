stent outbox with `queued` → `sent`/`failed`; Resend API and webhook delivery via stdlib `urllib`; idempotent by event key.
- **Frontend:** rebuilt into typed components (`App`, `Onboarding`, `tabs/*`); Vite proxy `/api`; session restore and 401 handling; form/chat/email intake; incident detail actions (status, assign, reserve, repair, override); booking conflict panel with affected classes and alternatives; approvals with disabled state and explanation; Resources availability toggles; Analytics and Activity tabs; accessibility labels, error/notice dismiss buttons, responsive CSS.
- **Removed:** `backend/server.js`, `backend/package.json`, `backend/package-lock.json`, `backend/node_modules`, Windows `.venv`, `frontend/script.js`, `frontend/style.css`, `REDESIGN_NOTES.md`, committed database file.
- **Added:** 33 backend tests, `backend/.env.example`, `frontend/.env.example`, `requirements-dev.txt`, `CONTRIBUTING.md`, `docs/AUDIT.md`, rewritten README.

## 4. Mock/static behaviour replaced with real behaviour

| Was simulated / static | Now |
|---|---|
| Notification "delivery" claimed only by a label; separate unused Express/Resend script | Outbox with honest status; real Resend/webhook delivery when configured; `sent` only on provider success |
| Plaintext seeded passwords and non-revocable demo token | PBKDF2 hashes, signed tokens, logout revocation, role-change invalidation |
| Purchase approval "simulated replenishment +1 unit" | Revalidated execution: stock received, reserved for the incident, incident unblocked |
| Assignment workload as static increasing counter | Live count of active assigned incidents; automatic reassignment on unavailability |
| Room availability flag never changed | Critical incidents/manager actions take rooms out of service; resolving restores them; bookings respect it |
| README-only claims of SLA escalation, repair approvals, duplicate-safe repeats | Implemented and covered by tests |
| Hard-coded API URL | Same-origin `/api` via Vite