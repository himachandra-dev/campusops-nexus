 proxy (configurable with `VITE_API_URL`) |
| Stale frontend session ignored on reload | Token restored via `/api/me`, expired sessions cleared automatically |

## 5. Features that need external credentials or services

| Feature | Requirement | Status here |
|---|---|---|
| Real email sending | `RESEND_API_KEY` (+ verified sender in `EMAIL_FROM`; recipient email set on the user or an `@` recipient) | **BLOCKED** — no key available; code path written, unverified against the live Resend API. Outb