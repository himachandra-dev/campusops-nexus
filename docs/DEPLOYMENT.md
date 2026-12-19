# CampusOps Nexus — Production Deployment Guide

Date: 2026-12-19. Scope: how to run the app outside a demo machine, and what is still
missing before a real production launch. See `docs/AUDIT.md` section 12 for the current
readiness assessment.

> **Current status:** this is not a production-hardened release. The application has no
> production mode, no mandatory signing secret, no security-header middleware and no
> one-time demo seeding. The sections below state what the reverse proxy must provide and
> what remains a follow-up change.

## 1. Recommended topology

Serve the frontend and the API from **one HTTPS origin** behind a reverse proxy:

```
Browser ──HTTPS──▶ Reverse proxy (TLS, HSTS, request size limits)
                     ├── /            → frontend/dist (static files)
                     ├── /api/*       → 127.0.0.1:8000 (uvicorn)
                     └── /docs, /openapi.json → block or restrict in production
```

- The frontend calls the same-origin `/api` path by default, so no CORS entry is needed in
  this setup.
- If the frontend is hosted on a different origin, set `VITE_API_URL` at build time (for
  example `https://api.campus.example.edu/api`) and list the frontend origin in
  `CORS_ORIGINS`. Never use `*`.
- Use **one uvicorn worker** for now. Multiple workers on the same host share the SQLite
  file and the login-throttle table, but SQLite allows only one writer at a time. See
  section 8 for the remaining upgrade path.

## 2. Production environment variables

Backend (`backend/.env` or process environment — environment variables win over `.env`):

| Variable | Production value | Notes |
|---|---|---|
| `CAMPUSOPS_SECRET` | long random string | **Strongly recommended.** The app does not require it. An empty value uses the public development fallback secret and logs a warning. Generate one with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Keep it only in the environment or a secret manager. Changing it signs out every user. |
| `CAMPUSOPS_DB` | `/var/lib/campusops/campusops.db` | Path to the SQLite file. Use an absolute path on a persistent disk owned by the service user. |
| `CAMPUSOPS_TOKEN_TTL` | `28800` (8 h) | Session lifetime in seconds. Shorter means more sign-ins; there is no refresh token. |
| `REPAIR_APPROVAL_THRESHOLD` | `3000` | Repairs at or above this amount need a second approver. |
| `CAMPUSOPS_THROTTLE_BACKEND` | `database` | Shared store for login throttling. Use `database` (default) in production so all workers share limits; `memory` only for single-process tests or demos. |
| `CAMPUSOPS_THROTTLE_WINDOW` | `300` | Seconds over which failed login attempts are counted. |
| `CAMPUSOPS_THROTTLE_MAX_FAILURES` | `8` | Failed attempts per client IP and username before a 429 is returned. |
| `CAMPUSOPS_THROTTLE_MAX_CLIENT_FAILURES` | `40` | Failed attempts per client IP before a 429 is returned. |
| `CORS_ORIGINS` | `https://campus.example.edu` | Extra comma-separated exact origins. Needed only when the frontend and API are on different origins. The app also always allows localhost, 127.0.0.1 and `*.agent37.app` through a hard-coded regex; no production switch disables it. |
| `RESEND_API_KEY` | `re_...` | Optional. Without it, email notifications stay `queued` in the outbox. |
| `EMAIL_FROM` | verified sender | Must be a domain verified in Resend. |
| `RESEND_API_URL` | `https://api.resend.com/emails` | Override only for a proxy or test receiver. |
| `WEBHOOK_URL` | `https://hooks.example.edu/campusops` | Optional. Must be reachable from the backend; a 2xx response marks the notification `sent`. |

`CAMPUSOPS_ENV` and `CORS_ORIGIN_REGEX` are not read by the current application. The
application has no production mode. If `CAMPUSOPS_SECRET` is empty, it logs a warning and
uses the public development fallback secret.

Frontend (`frontend/.env.production` or build-time environment):

| Variable | Value | Notes |
|---|---|---|
| `VITE_API_URL` | `/api` (same origin) or `https://api.campus.example.edu/api` | Vite inlines this value at build time. |
| `VITE_API_PROXY_TARGET` | dev only | Not used in a production build. |

Health endpoint: `GET /api/health` returns `{"status":"ok","database":"ok","integrations":{...}}`
and does not expose secrets or raw database errors. The `integrations` field shows
`resend` / `outbox-only` and `configured` / `outbox-only`.

## 3. HTTPS and CORS

- Terminate TLS at the reverse proxy. Redirect HTTP to HTTPS. Add HSTS and other security
  headers at the proxy if required; the FastAPI app does not send HSTS or security headers.
- Tokens are sent in the `Authorization: Bearer` header, not in cookies. The frontend stores
  the token in `localStorage`, so XSS would be able to read it: keep dependencies patched,
  add a Content-Security-Policy at the proxy, and do not inject untrusted HTML.
- CORS is an allowlist (`CORS_ORIGINS`), but the hard-coded development and preview regex
  is always active (localhost, 127.0.0.1 and `*.agent37.app`). `CORS_ORIGINS` adds allowed
  origins; it does not remove those defaults. A production mode to disable them is not
  implemented; restrict access at the proxy if that matters.
- Login throttling uses `request.client.host`. Run uvicorn with `--proxy-headers
  --forwarded-allow-ips=127.0.0.1` and make the proxy overwrite `X-Forwarded-For`, otherwise
  every client shares one throttle bucket (the proxy's IP).
- Set `--no-server-header` or hide the `Server` header at the proxy if your policy requires
  it. Block `/docs` and `/openapi.json` at the proxy if the API schema should not be public.

## 4. Build and run

### Backend

```bash
cd backend
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
# set the environment variables from section 2 (for example in .env)
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1 \
  --proxy-headers --forwarded-allow-ips=127.0.0.1
```

Use a process supervisor (systemd, Docker restart policy, etc.) so the service restarts
after a crash or reboot. Startup creates the database, applies additive migrations and
runs the demo seed on every start. If `CAMPUSOPS_SECRET` is missing, startup logs a warning
and uses the public development fallback secret; it does not fail. See section 5 for what
the repeated seed does to demo accounts.

Example systemd unit (adjust paths and user):

```ini
[Unit]
Description=CampusOps Nexus API
After=network.target

[Service]
User=campusops
WorkingDirectory=/opt/campusops/backend
EnvironmentFile=/etc/campusops/campusops.env
ExecStart=/opt/campusops/backend/.venv/bin/python -m uvicorn app.main:app \
  --host 127.0.0.1 --port 8000 --workers 1 \
  --proxy-headers --forwarded-allow-ips=127.0.0.1
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

### Frontend

```bash
cd frontend
npm ci
npm run build          # type-check + production bundle in frontend/dist
```

Serve `frontend/dist` as static files from the proxy. Example nginx server block (add your
TLS certificates and security headers; the API does not set these headers):

```nginx
server {
    listen 443 ssl;
    server_name campus.example.edu;

    root /opt/campusops/frontend/dist;
    index index.html;

    add_header X-Content-Type-Options nosniff always;
    add_header X-Frame-Options DENY always;
    add_header Referrer-Policy no-referrer always;
    # Add HSTS here after confirming HTTPS works: add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    location /api/ {
        proxy_pass http://127.0.0.1:8000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 1m;
    }

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

## 5. Database backup, restore and migrations

The database is a single SQLite file (`CAMPUSOPS_DB`) plus temporary `-wal` / `-shm` files.

**Backup (online, consistent):**

```bash
sqlite3 /var/lib/campusops/campusops.db ".backup '/var/backups/campusops-$(date +%F-%H%M).db'"
```

If the `sqlite3` CLI is not installed, stop the service and copy the file (with any
`-wal` file). Keep several daily backups off the server, restrict permissions (`chmod 600`),
and test a restore regularly.

**Restore:** stop the service, replace `campusops.db` with the backup (remove stale
`-wal`/`-shm` files), start the service, then check `GET /api/health` and sign in.

**Migrations:** schema changes are additive and run automatically on startup
(`database.MIGRATIONS` adds missing columns with `ALTER TABLE`; data is not dropped).
Before upgrading: take a backup, deploy the new code, restart, check the health endpoint
and the log for errors. Rollback = restore the backup and the previous code.

**Demo accounts:** the seed loop in `database._seed()` runs on every startup. For each
seeded account (`student`, `tech`, `manager`, `facilities`, `procurement`, `admin`), it
inserts the account if it is missing and resets its role and name to the seed values. A
changed password is kept for an existing row, but a deleted demo account is created again
with its published demo password. Deleting a demo account therefore does not persist
across a restart, and changing a seeded account's role does not persist. A one-time seed
fix is a follow-up change.

Before exposing a fresh deployment:

1. Reset every demo password with the script below. Do not rely on deleting demo accounts
   with the current seed behavior.
2. Create real accounts through sign-up (Student / Faculty) and promote them with
   `PATCH /api/admin/users/{username}` as the System Administrator.
3. There is no in-app password reset yet. To set a password directly, run from `backend/`:

```bash
python - <<'EOF'
from app.database import connect
from app.security import hash_password
username, new_password = "admin", "use-a-long-unique-password"
with connect() as c:
    c.execute("UPDATE users SET password=?, token_version=token_version+1 WHERE username=?", (hash_password(new_password), username))
EOF
```

## 6. Health checks and monitoring

- **Uptime check:** `GET https://campus.example.edu/api/health` every 60 s; alert when the
  status is not 200 or the body `status` is not `ok`. The endpoint checks the database with
  `SELECT 1` and reports integration modes.
- **Logs:** the API logs one line per `/api/` request with method, path, status and duration
  (no bodies, tokens or passwords). Ship stdout/journald to your log system; alert on 5xx
  responses and on spikes of 429 responses (throttle) or 401/403 responses.
- **Outbox:** watch for notifications stuck in `queued` (provider not configured) or
  `failed` (provider error text is stored in `notifications.error`):

```bash
sqlite3 /var/lib/campusops/campusops.db "SELECT status, COUNT(*) FROM notifications GROUP BY status;"
sqlite3 /var/lib/campusops/campusops.db "SELECT id, channel, recipient, error FROM notifications WHERE status='failed' ORDER BY id DESC LIMIT 20;"
```

- **Disk and backups:** monitor free space for the database and backups, and alert if the
  newest backup is older than 24 h.
- **Security:** watch for repeated 429 on `/api/auth/login` (credential stuffing) and 403 on
  admin routes; keep Python and npm dependencies patched (`pip-audit`, `npm audit` in CI).

## 7. Post-deployment smoke test

1. `GET /api/health` → `status: ok`.
2. Open the site over HTTPS; the sign-in page loads with the 3D campus; browser console has
   no errors.
3. Sign in as the System Administrator; open every workspace once.
4. Run the flow from README "Try the disruption scenarios": report an issue, assign it,
   approve the purchase as the Procurement Approver, book a room with a conflict, and check
   the notification outbox.
5. Confirm CORS: a request from a non-listed origin gets no `Access-Control-Allow-Origin`
   header.
6. Confirm the backup job wrote a file and `sqlite3 <backup> "PRAGMA integrity_check;"`
   returns `ok`.

## 8. Known gaps before a real launch

| Gap | Impact | Recommended work |
|---|---|---|
| Login throttle uses the shared SQLite database | Shared across workers on the same database file; multi-instance deployments still need a shared database (or Redis) | Keep `CAMPUSOPS_THROTTLE_BACKEND=database` (default) in production; use `memory` only for single-process tests or demos |
| SQLite, single instance | One writer at a time | PostgreSQL + migrations (Alembic) for concurrent production load or multiple instances |
| No password reset / email verification | Users cannot recover accounts; emails are not proven | Add reset tokens and verification emails through Resend once a key and verified domain exist |
| Seeded demo passwords | Known credentials if left in place | Reset demo passwords before exposure (section 5). The seed reruns on every start and recreates deleted demo accounts, so deletion alone is not durable |
| No production mode or mandatory secret | The public development fallback secret and always-on localhost/preview CORS regex remain active | Add a production mode that refuses weak secrets and disables development CORS defaults (follow-up) |
| No API security headers | Framing, MIME-sniffing, referrer, cache and HSTS headers rely on proxy configuration | Configure headers at the proxy now; add API middleware in the security follow-up |
| Email validation is basic | Admin email checks only for `@` and no space; inbound mail checks only for `@` | Use one strict email pattern or validated email type in the security follow-up |
| Plaintext password fallback | `verify_password` still accepts a non-prefixed plaintext row at runtime | Reject plaintext rows and rely on the startup migration in the security follow-up |
| Frontend E2E coverage | Playwright suite under `frontend/e2e/` covers landing, sign-in, roles, incidents, intake, staff, bookings, inventory, approvals, notifications, analytics, administration, 3D campus and responsive viewports | Run with `npm run test:e2e` (requires the backend on port 8011 and Vite on 5180) |
| No pagination on list endpoints | Large datasets slow the dashboard | Add limit/offset and server-side filters |
| Audit log has actor usernames, not IP/user agent | Limited forensic detail | Store actor IP and user agent in `event_log` |
| Real email/webhook delivery not verified against external providers | Provider-side behaviour (bounces, signatures) is untested | Configure `RESEND_API_KEY` / `WEBHOOK_URL` in staging and verify end to end |
