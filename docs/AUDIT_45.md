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
| Production token secret | `CAMPUSOPS_SECRET` | Supported; a development fallback with a startup warning is used locally. |
