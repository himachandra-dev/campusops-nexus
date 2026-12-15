## 6. Test report

### Manual browser checks (live app: FastAPI on :8000, Vite dev server proxying `/api`)

| Check | Expected | Actual | Result |
|---|---|---|---|
| Load app, skip intro | Login screen | Login screen shown | PASS |
| Sign in `facilities / facilities123` | Dashboard with seeded data | 2 open requests, incidents #1/#2, stock, pending approval #1, footer “API connected” | PASS |
| Form intake “Water leak from pipe in washroom at Block B Room 201, urgent” | New incident assigned, notification queued | Incident #3 created (Assigned), assigned to Arun Das, `email:queued` | PASS |
| Chat intake “The projector is not working” then “It is in A-103” | Assistant asks for location, then creates incident | Assistant asked for location; incident #4 created at A-103 (Assigned) | PASS |
| Booking A-102 Tue 10:30–11:30 “Study group” | 409 with affected class and alternatives | Error banner, CS102 affected class, 6 free alternatives, override not allowed | PASS |
| Pick alternative C-302 and book | Booking confirmed | “Booking confirmed for C-302…”, row appears in Recent bookings | PASS |
| Approvals as Facilities Admin | Approve/Reject disabled (no permission) | Both disabled; “open incident” available | PASS |
| Sign out, sign in as `procurement`, approve #1 | Approval executed; incident #2 unblocked; part reserved | `Approval #1 approved and executed.`; incident #2 Assigned, `part_reserved=1`, blocked reason cleared, AP-01 qty 0 | PASS |
| Real email delivery through Resend | Provider accepts message, status `sent` | No `RESEND_API_KEY` available | BLOCKED |
| Webhook delivery | Receiver returns 2xx, status `sent` | No `WEBHOOK_URL` available | BLOCKED |
| 3D Campus tab interaction, dark theme, mobile widths | Renders and works | Not exercised during this pass (covered in the Phase 12 pass below) | PASS (Phase 12) |
| Student / Technician browser views | Scoped UI | API-level scope covered by tests; browser view not opened during this pass | NOT TESTED (API PASS) |
