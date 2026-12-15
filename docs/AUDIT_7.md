## 7. Security audit

| Check | Result |
|---|---|
| Exposed API keys / secrets in repository | None. `.env` files are git-ignored; `.env.example` contains placeholders only. |
| Hard-coded credentials | Demo seed accounts only, documented as fictional; passwords are PBKDF2 hashes in the DB. Must be removed/changed before real use. |
| Password storage | PBKDF2-SHA256, 240,000 iterations, random 16-byte salt, constant-time comparison. |
| Session handling | HMAC-SHA256 signed token (payload + signature), expiry, `jti` revocation list, `token_version` invalidation on role change, logout endpoint. Dev signing secret fallback logs a warning. |
| Authorization | Every `/api` route except `signup`, `login`, `health` requires a bearer token and a specific permission; reads are scoped by role; technicians restricted to their own incidents; approval requester ≠ approver. |
| Input handling | Pydantic length/pattern/range constraints, SQL parameterised queries, JSON payloads validated when executed, React escapes rendered output. |
| Sensitive data in logs | Request logs contain method, path, status, duration only — no bodies, tokens or passwords. |
| Data exposure | Health endpoint exposes only provider mode (`resend`/`outbox-only`), not keys. Student/Technician dashboards omit staff, inventory, approvals and campus analytics. Outbox filtered for non-privileged roles. |
| CORS | Explicit origins (localhost 5173/5174) plus dev preview regex; tighten `CORS_ORIGINS` for production. Dev uses same-origin Vite proxy. |
| Dependencies | Kept minimal (FastAPI, uvicorn, pydantic; React, Three.js, lucide-react). `npm audit` / `pip-audit` were not run in this environment — run them in CI. |
| Unsafe file uploads | None (no upload feature). |
