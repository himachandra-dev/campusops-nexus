## 8. Additional features implemented

- **Essential:** chat intake with clarification, simulated email inbox, maintenance history, repair/override approvals, SLA escalation notifications, staff/room availability management, session restore and logout revocation, analytics for SLA compliance and recurring incidents.
- **Recommended (implemented):** request-level idempotency keys (`event_key`) across incidents, email and bookings; structured conflict payloads with alternatives; admin user/role management with token invalidation; centralised error handling and toast-style alerts.
- **Deferred (recommended in README):** automated frontend tests, PostgreSQL migration, shared rate-limit store, optional LLM extraction, email verification/password reset.

## 9. Final repository layout

```
campusops_work/
├── .gitignore
├── README.md
├── CONTRIBUTING.md
├── backend/
│   ├── app/{main.py, config.py, security.py, database.py, __init__.py}
│   ├── app/services/{intake.py, workflows.py, notifications.py, __init__.py}
│   ├── tests/{conftest.py, test_api.py}
│   ├── requirements.txt
│   ├── requirements-dev.txt
│   └── .env.example
├── frontend/
│   ├── index.html, package.json, package-lock.json, tsconfig.json, vite.config.ts
│   ├── public/{favicon-96.png, horizon-mark.png}
│   ├── src/{main.tsx, App.tsx, Landing.tsx, CinematicScene.tsx, motion.tsx, Onboarding.tsx, CampusTwin.tsx, api.ts, types.ts, format.ts, styles.css, vite-env.d.ts}
│   ├── src/tabs/{Overview,Incidents,Resources,Bookings,Approvals,Analytics,Activity}.tsx
│   └── .env.example
└── docs/
    ├── AUDIT.md
    └── screenshots/ (landing, auth, dashboard, analytics, campus-3d desktop + mobile, intake, incident-detail, resources, activity)
```

Runtime files (`backend/campusops.db`, `.venv`, `node_modules`, `dist`, `.env`) are ignored by Git.
