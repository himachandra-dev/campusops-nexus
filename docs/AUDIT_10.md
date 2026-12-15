## 10. Phase 12 — cinematic 3D redesign

**Scope:** visual reimagining of every screen with the same purpose, routes, permissions and workflows.
Token key (`campusops-token`), API helper and all tab logic preserved. Backend workflows unchanged; the only
backend addition is the read-only `GET /api/public/summary` endpoint that feeds real counts and role metadata
to the landing page.

**What changed**

- New design system in `frontend/src/styles.css`: the "Operations Atlas" identity — warm paper (`#f1ece1`), deep ink (`#111c24`), vermilion (`#ff4a1c`), cobalt (`#2547ff`) and lime (`#d8f26b`); Instrument Serif display, Space Grotesk UI, IBM Plex Mono labels; thin ink borders, hard offset shadows, faint paper grid, numbered sections, responsive breakpoints at 1120/980/700/430 px and `prefers-reduced-motion` overrides.
- New original opening sequence (`IntroSequence.tsx`): CSS/SVG sun, word reveal, skyline, counter and progress rule; skip button plus Escape/Enter/Space; scroll lock; curtain lift; `sessionStorage` once-per-session memory; never runs for reduced motion. No video existed in the project, so no clip is reused.
- New public landing page (`Landing.tsx`): layered day/night campus render hero (supplied moodboard images), live hero facts from `GET /api/public/summary`, black ticker, dark interactive-model band with the procedural Three.js maquette (`CinematicScene.tsx`), numbered report → route → resolve steps, workflow cards, the two seeded scenarios from the original README, a visual-reference gallery using the supplied dashboard boards, the live role index, CTA and footer. All names, counts, roles, SLA hours, intake channels and approval kinds come from the project's own README wording or from the live summary endpoint; the error state shows a plain note instead of fallback numbers.
- New read-only endpoint `GET /api/public/summary` (`backend/app/main.py`, covered by `test_public_summary_reports_live_campus_facts`): live counts from SQLite (rooms, buildings, staff, inventory, class slots, availability) plus backend constants (roles with authority labels, intake channels, approval kinds, SLA hours, repair threshold).
- `CinematicScene.tsx` rewritten as a daylight architectural maquette: stone plinth, cream massing blocks with printed facade textures, vermilion dome/track, cobalt pond, trees and dust motes, soft shadows, pointer parallax, offscreen/hidden pause, static frame for reduced motion and an inline isometric SVG fallback when WebGL is unavailable.
- Auth screen rebuilt as a paper layout: the maquette behind editorial copy on the left, a solid paper form card with an ink border and hard shadow on the right, single column on mobile. Sign-in, sign-up and demo-account details unchanged.
- App shell: ink sidebar with numbered navigation and a paper active pill; paper workspace with a faint grid; session restore loader, page/tab transitions, restyled alerts, tabular views, drawer, chat, booking and approval states. Overview uses live metrics, count-up numbers, an SLA readiness ring, priority rows, inventory and approval summaries. Analytics keeps its SVG donuts and animated bars; Resources and Bookings were aligned to the new card/table/panel system.
- 3D Campus tab: palette and lighting reworked for the new identity — cream buildings, ink window grids, vermilion/lime/cobalt roof accents, warm lights and an ink stage; header, toolbar, pins and details drawer restyled; narrow screens pull the camera back. Still lazy-loaded with `React.lazy` + `Suspense`.
- Accessibility: focus-visible outlines, semantic buttons/labels preserved, reduced-motion static frame and instant reveals/counters, light `color-scheme` on form controls.

**Phase 12 verification (live app: FastAPI :8000 + Vite :3000 proxy)**

| Check | Result |
|---|---|
| `npm run build` (`tsc -b && vite build`) | PASS (exit 0; >500 kB chunk advisory from Three.js) |
| Opening sequence: plays once, skips, does not replay on reload, hidden for reduced motion | PASS (fresh session → intro, auto end → no intro; reload → no intro; emulated reduce → no intro) |
| Landing renders with hero renders, maquette, ticker, sections, references, reveals | PASS (desktop 1440×900 and mobile 390×844; no horizontal overflow) |
| Landing → auth → sign in → dashboard; sign out returns to landing, token cleared | PASS |
| Auth sign-up toggle, back-to-home button | PASS (3 fields shown; returns to landing) |
| Navigation across all 8 tabs; cross-tab “open incident” from Approvals opens incident drawer | PASS |
| Incident detail drawer opens/closes and layers above mobile nav | PASS (fixed stacking-context issue in `.tab-stage`) |
| Intake panel opens from “New request”; Form/Chat/Simulated email modes present | PASS |
| Booking conflict UI, stock, staff, room cards, activity log render | PASS |
| 3D Campus tab lazy loads, canvas sized, 7 pin tags, toolbar + drawer positioned | PASS (desktop and mobile; camera pulls back on narrow screens) |
| No horizontal overflow at 500 px across tabs or at 1440 px | PASS (fixed grid min-width on `.panel`) |
| WebGL unavailable → inline isometric SVG maquette fallback (code path in `CinematicScene.tsx`) | Present; not separately exercised in this round |
| `prefers-reduced-motion` → intro skipped, static scene, reveals visible | PASS (verified with emulated reduced motion) |
| Browser console errors | None observed in the inspected pages |
| Screenshots captured | `docs/screenshots/*` (landing, auth, dashboard, analytics, campus-3d desktop + mobile, intake, incident-detail, resources, activity) |
| Supplied moodboard images included | PASS (two campus renders in the hero, two dashboard boards in the reference section; all four serve correctly) |
| Regression: backend tests after adding `/api/public/summary` | PASS (34 passed: all 33 existing workflow tests + new public summary test) |
| Landing facts/roles match the live API (no hard-coded sample data) | PASS (summary fetched from `/api/public/summary`; roles, counts, SLA hours verified in the rendered page) |
