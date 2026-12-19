# CampusOps Nexus — Audit, Fixes and Verification Report

Date: 2026-12-15. Scope: the uploaded `Horizon_Campus_Elite_v1_4` hackathon zip (project
`campusops_work`). The untouched original is kept outside this repository as `_backup_original`.

## 1. Problem statement vs. original implementation

| Requirement | Original state | Final state |
|---|---|---|
| Intake via form, chat or simulated email | Form text only | Form, chat with clarification questions, simulated inbound email inbox |
| Extract type/location/urgency/assets; ask for missing details | Rules existed; unknown room codes accepted; no part mapping | Rules extended (Block/Room parsing, room validation, part mapping); clarification on missing/invalid location |
| AI categorisation, duplicate detection, correlation, summaries | Basic keyword rules; correlation by category+location; template summary | Same deterministic engine, now with related-report lists, preview duplicates, correlation group links and notifications |
| Campus data: buildings, rooms, equipment, staff skills/shifts, inventory, history | Rooms, staff, inventory, incidents. No timetable, no maintenance history, staff duplicated on every start | Rooms (+floor/kind), classes/exams timetable, staff (unique, capacity), inventory (+unit cost), maintenance history auto-written on resolution |
| Assignment by skills, workload, priority, availability | Score in code; workload was a counter that only increased | Live workload from active incidents, capacity limit, skill requirement, shift bonus; assignment by manager/facilities |
| Reassignment when conditions change | Manual assign rejected unavailable staff; nothing else | Marking a technician unavailable auto-reassigns active incidents to the next qualified technician or returns them to the queue; override approval path |
| Bookings: double-booking, affected classes, alternatives | Booking overlap check + alternatives; no classes | Checks bookings **and** the weekly class/exam timetable; returns conflict, affected classes, free alternatives; override approval for out-of-service/busy rooms |
| Parts reservation, blocked when unavailable | Decrement on create; reserve endpoint; blocked on zero stock | Atomic decrement, blocked status, idempotent reserve, purchase approval de-duplicated per incident |
| Approvals: purchase, costly repair, override; constraints revalidated | Purchase approvals only; approval added +1 stock blindly | Three kinds; permission per kind; separation of duties; constraints revalidated before execution; invalid approvals marked `Invalidated` |
| SLA tracking, escalation, notifications | Due time + overdue count | Due time, idempotent escalation job, manager/facilities notifications, `escalated` flag and event log |
| Analytics | Open, resolved, resolution rate, overdue, low stock, utilisation | Adds SLA compliance %, average resolution time, escalations, out-of-stock, shortage list, recurring incidents, category and source breakdown, repair spend |
| Backend RBAC (6 roles), no self-approval | Permission map existed; dashboard returned everything to everyone; any technician could update any incident | Every route checks permissions; dashboard/list/detail scoped by role; technicians only update/reserve their own incidents; self-approval blocked for all roles including admin |
| Persistent DB, fictional data | SQLite, small seed | SQLite with full seed (8 rooms, 5 staff, 5 SKUs, 11 classes, 5 history rows, 2 incidents, approvals) |
| Two disruption scenarios | Seeds only; README described flows that partly did not exist | Seeds + working live flows (see README) |
| Validated transitions, repeated events safe | Transition map; repeats returned errors | Transition map + idempotent repeats (status, approval, reserve, event keys for incident/email/booking) |
| Simulated external integration | Outbox labels only; unused Express/Resend script | Outbox with honest `queued`/`sent`/`failed` status and optional real Resend/webhook delivery |
