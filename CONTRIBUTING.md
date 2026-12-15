# Contributing

Thanks for helping improve CampusOps Nexus.

## Set-up

Follow the “Run locally” section of the README. For development also install the test tools:

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
```

## Before you open a pull request

1. Run the backend tests and the frontend build:
   ```bash
   python -m pytest backend/tests -q
   cd frontend && npm run build
   ```
2. Add or update a test in `backend/tests/test_api.py` for any change to business rules
   (permissions, stock, bookings, approvals, SLA, intake). The tests use a fresh database per test.
3. Do not commit secrets, `.env` files, database files, `node_modules`, virtual environments or
   build output. `.gitignore` already excludes them.
4. Keep deterministic rules deterministic. AI/LLM features may only *propose* fields; permissions,
   stock, scheduling and approvals must stay in backend rules with tests.

## Style

- Python: clear functions in `app/services/*`, type hints, no new runtime dependencies without a
  strong reason. Use `WorkflowError(status, detail)` for expected business-rule failures.
- Frontend: TypeScript strict; call the API through `src/api.ts`; keep permission checks in the UI
  as hints only — the backend is the source of truth.
- Database changes must be additive (add tables/columns and a migration entry in
  `app/database.py`) so existing local database files keep working.

## Security

Report security problems privately to the repository owner. Never include real personal data;
the seeded campus dataset is fictional.

## License

No license has been chosen yet. By contributing you agree that your contribution can be released
under the license the repository owner selects.
