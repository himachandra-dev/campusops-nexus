ing the redesign, API contracts or permissions.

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

