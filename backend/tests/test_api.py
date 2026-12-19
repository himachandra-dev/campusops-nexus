"""End-to-end API tests for CampusOps Nexus.

Run with:  .venv-linux/bin/python -m pytest backend/tests -q   (from campusops_work)
"""
import sqlite3
from datetime import datetime, timedelta

from conftest import TMP_DB, login


def _db():
    conn = sqlite3.connect(TMP_DB)
    conn.row_factory = sqlite3.Row
    return conn


# --------------------------------------------------------------------------- baseline

def test_health_and_root(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["database"] == "ok"
    assert body["integrations"] == {"email": "outbox-only", "webhook": "outbox-only"}
    assert client.get("/").json()["name"] == "CampusOps Nexus API"


def test_public_summary_reports_live_campus_facts(client):
    r = client.get("/api/public/summary")
    assert r.status_code == 200
    body = r.json()
    assert body["name"] == "Horizon Campus" and body["platform"] == "CampusOps Nexus"
    assert body["counts"]["rooms"] == 8 and body["counts"]["staff"] == 5
    assert body["counts"]["inventory_items"] == 5 and body["counts"]["class_slots"] == 11
    assert [role["name"] for role in body["roles"]][0] == "Student / Faculty"
    assert len(body["roles"]) == 6
    assert body["sla_hours"] == {"Critical": 1, "High": 4, "Medium": 24, "Low": 72}
    assert body["intake_channels"] == ["Form", "Chat", "Simulated email"]
    assert body["approval_kinds"] == ["Purchase", "Repair", "Override"]


def test_seed_is_idempotent_no_staff_duplicates(client):
    from app.database import init_db
    init_db()
    init_db()
    with _db() as c:
        assert c.execute("SELECT COUNT(*) FROM staff").fetchone()[0] == 5
        assert c.execute("SELECT COUNT(*) FROM rooms").fetchone()[0] == 8
        assert c.execute("SELECT COUNT(*) FROM incidents").fetchone()[0] == 2
        assert c.execute("SELECT COUNT(*) FROM classes").fetchone()[0] == 11
        assert c.execute("SELECT COUNT(*) FROM maintenance_history").fetchone()[0] == 5


def test_passwords_are_hashed_not_plaintext(client):
    with _db() as c:
        rows = c.execute("SELECT password FROM users").fetchall()
    assert rows
    for row in rows:
        assert row["password"].startswith("pbkdf2_sha256$")


# --------------------------------------------------------------------------- auth

def test_login_signup_logout_flow(client, student):
    assert client.post("/api/auth/login", json={"username": "student", "password": "wrong"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "nobody", "password": "x"}).status_code == 401

    me = client.get("/api/me", headers=student)
    assert me.status_code == 200
    assert me.json()["role"] == "Student / Faculty"
    assert "create_incident" in me.json()["permissions"]

    r = client.post("/api/auth/signup", json={"username": "newuser", "password": "longpassword", "name": "New User"})
    assert r.status_code == 201
    assert r.json()["role"] == "Student / Faculty"
    assert client.post("/api/auth/signup", json={"username": "newuser", "password": "longpassword", "name": "New User"}).status_code == 409
    assert client.post("/api/auth/signup", json={"username": "short", "password": "123", "name": "X"}).status_code == 422
    new_headers = login(client, "newuser", "longpassword")

    assert client.post("/api/auth/logout", headers=new_headers).status_code == 200
    assert client.get("/api/me", headers=new_headers).status_code == 401
    # Logging out one session must not affect other users.
    assert client.get("/api/me", headers=student).status_code == 200


def test_requests_without_token_are_rejected(client):
    for method, path in [("get", "/api/dashboard"), ("get", "/api/incidents"), ("post", "/api/incidents"), ("get", "/api/analytics")]:
        r = getattr(client, method)(path)
        assert r.status_code == 401, path
    assert client.get("/api/me", headers={"Authorization": "Bearer not.a.token"}).status_code == 401


def test_tampered_token_is_rejected(client, facilities):
    token = facilities["Authorization"].split(" ")[1]
    payload, sig = token.split(".")
    tampered = payload[:-2] + ("AA" if payload[-2:] != "AA" else "BB") + "." + sig
    assert client.get("/api/me", headers={"Authorization": f"Bearer {tampered}"}).status_code == 401


# --------------------------------------------------------------------------- RBAC & scoping

def test_role_based_access_control(client, student, tech, procurement, facilities):
    # Student can report and book, but cannot do operations actions.
    assert client.get("/api/analytics", headers=student).status_code == 403
    assert client.patch("/api/incidents/1/status", headers=student, json={"status": "Resolved"}).status_code == 403
    assert client.post("/api/incidents/1/assign", headers=student, json={"staff_id": 2}).status_code == 403
    assert client.get("/api/events", headers=student).status_code == 403
    assert client.get("/api/inbox", headers=student).status_code == 403
    # Procurement approver cannot create incidents or update status.
    assert client.post("/api/incidents", headers=procurement, json={"text": "wi-fi down in library"}).status_code == 403
    assert client.patch("/api/incidents/1/status", headers=procurement, json={"status": "Resolved"}).status_code == 403
    # Technician cannot assign or manage rooms/staff.
    assert client.post("/api/incidents/1/assign", headers=tech, json={"staff_id": 2}).status_code == 403
    assert client.post("/api/rooms/A-102/availability", headers=tech, json={"available": False}).status_code == 403
    assert client.put("/api/staff/1/availability", headers=tech, json={"available": False}).status_code == 403
    # Only System Administrator manages users.
    assert client.get("/api/admin/users", headers=facilities).status_code == 403


def test_dashboard_is_scoped_by_role(client, student, tech, facilities):
    s = client.get("/api/dashboard", headers=student).json()
    assert s["scope"] == "own"
    assert [i["id"] for i in s["incidents"]] == [2]
    assert s["staff"] == [] and s["approvals"] == [] and s["inventory"] == []
    assert s["analytics"].get("scoped") is True

    t = client.get("/api/dashboard", headers=tech).json()
    assert t["scope"] == "assigned"
    assert [i["id"] for i in t["incidents"]] == [1]
    assert t["approvals"] == []

    f = client.get("/api/dashboard", headers=facilities).json()
    assert f["scope"] == "all"
    assert {i["id"] for i in f["incidents"]} == {1, 2}
    assert len(f["staff"]) == 5 and len(f["rooms"]) == 8
    assert f["integrations"] == {"email": "outbox-only", "webhook": "outbox-only"}


def test_incident_list_and_detail_scoping(client, student, tech, facilities):
    assert [i["id"] for i in client.get("/api/incidents", headers=student).json()] == [2]
    assert client.get("/api/incidents/1", headers=student).status_code == 404
    assert client.get("/api/incidents/1", headers=tech).json()["id"] == 1
    assert client.get("/api/incidents/2", headers=tech).status_code == 404
    assert len(client.get("/api/incidents", headers=facilities).json()) == 2


# --------------------------------------------------------------------------- intake & correlation

def test_intake_preview_extracts_fields_and_asks_for_missing_location(client, facilities):
    p = client.post("/api/intake/preview", headers=facilities, json={"text": "The projector is broken"}).json()
    assert p["category"] == "Projector"
    assert p["location"] == ""
    assert any("location" in m for m in p["missing"])

    r = client.post("/api/incidents", headers=facilities, json={"text": "The projector is broken"})
    assert r.status_code == 422
    detail = r.json()["detail"]
    assert detail["missing"] and "location" in detail["missing"][0]

    p2 = client.post("/api/intake/preview", headers=facilities, json={"text": "Projector sparks and power failure in Block A Room 101 before tomorrow's exam"}).json()
    assert p2["category"] == "Electrical"
    assert p2["location"] == "A-101"
    assert p2["urgency"] == "Critical"
    assert p2["missing"] == []
    assert any(d["id"] == 1 for d in p2["possible_duplicates"])


def test_intake_rejects_unknown_room_code(client, facilities):
    r = client.post("/api/incidents", headers=facilities, json={"text": "Water leak in Z-999"})
    # Z-999 is not a known code; "water leak" also matches no code pattern, so location is missing.
    assert r.status_code == 422
    r2 = client.post("/api/incidents", headers=facilities, json={"text": "Water leak in D-901"})
    assert r2.status_code == 422


def test_create_incident_assignment_and_idempotent_event_key(client, facilities, student):
    text = "Water leak from pipe in washroom at Block B Room 201, urgent"
    r1 = client.post("/api/incidents", headers=student, json={"text": text, "event_key": "student-report-1"})
    assert r1.status_code == 200, r1.text
    b1 = r1.json()
    inc = b1["incident"]
    assert inc["category"] == "Plumbing" and inc["location"] == "B-201" and inc["urgency"] == "High"
    assert inc["status"] in ("Assigned", "Open")
    assert inc["required_part"] == "PIPE-1" and inc["part_reserved"] == 1
    assert b1["idempotent_replay"] is False
    # Reporters cannot spoof another reporter.
    assert inc["reporter"] == "student"

    r2 = client.post("/api/incidents", headers=student, json={"text": text, "event_key": "student-report-1"})
    assert r2.status_code == 200
    assert r2.json()["idempotent_replay"] is True
    assert r2.json()["incident"]["id"] == inc["id"]
    with _db() as c:
        assert c.execute("SELECT COUNT(*) FROM incidents WHERE title LIKE '%Water leak%'").fetchone()[0] == 1


def test_duplicate_report_correlates_with_existing_incident(client, student, facilities):
    r = client.post("/api/incidents", headers=student, json={"text": "Wi-Fi is down in the library, cannot connect"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["correlated_with"] == 2
    assert body["incident"]["correlation_group"] == "library-wifi-cluster"
    assert body["incident"]["status"] == "Blocked"
    assert body["approval"]["kind"] == "Purchase"
    assert body["approval"]["amount"] == 6500


def test_room_availability_updates_by_code_and_persists(client, student, tech, facilities):
    # Student and technician roles cannot change room availability.
    for headers in (student, tech):
        denied = client.post("/api/rooms/C-301/availability", headers=headers, json={"available": False})
        assert denied.status_code == 403

    # The Facilities Administrator can take the room out of service by room code.
    res = client.post(
        "/api/rooms/C-301/availability",
        headers=facilities,
        json={"available": False, "reason": "Projector repair"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["unchanged"] is False
    assert body["room"]["code"] == "C-301"
    assert not body["room"]["available"]
    assert any(c["course_code"] == "HS101" for c in body["affected_classes"])

    # The room list is reloaded from SQLite: C-301 changed and C-302 did not.
    rooms = {r["code"]: r for r in client.get("/api/rooms", headers=facilities).json()["rooms"]}
    assert rooms["C-301"]["available"] is False
    assert rooms["C-302"]["available"] is True

    # A fresh database connection sees the committed update by room code.
    with _db() as c:
        assert c.execute("SELECT available FROM rooms WHERE code='C-301'").fetchone()["available"] == 0
        assert c.execute("SELECT available FROM rooms WHERE code='C-302'").fetchone()["available"] == 1
        events = c.execute(
            "SELECT COUNT(*) FROM event_log WHERE event_type='room.availability_changed' AND payload LIKE '%C-301%'"
        ).fetchone()[0]
        assert events == 1


def test_critical_incident_takes_room_out_of_service_and_resolving_restores_it(client, manager, facilities):
    r = client.post("/api/incidents", headers=manager, json={"text": "Fire spark from projector in A-103, emergency!"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["incident"]["urgency"] == "Critical"
    assert body["room_impact"] is not None
    assert body["room_impact"]["affected_classes"], "A-103 has scheduled classes"
    assert body["room_impact"]["alternative_rooms"]
    rooms = {x["code"]: x for x in client.get("/api/rooms", headers=facilities).json()["rooms"]}
    assert rooms["A-103"]["available"] is False

    inc_id = body["incident"]["id"]
    assert body["incident"]["status"] == "Assigned"
    assert client.patch(f"/api/incidents/{inc_id}/status", headers=facilities, json={"status": "In Progress"}).status_code == 200
    assert client.patch(f"/api/incidents/{inc_id}/status", headers=facilities, json={"status": "Resolved"}).status_code == 200
    rooms = {x["code"]: x for x in client.get("/api/rooms", headers=facilities).json()["rooms"]}
    assert rooms["A-103"]["available"] is True


# --------------------------------------------------------------------------- assignments & reassignment

def test_technician_can_only_update_own_incident(client, tech, facilities):
    assert client.patch("/api/incidents/2/status", headers=tech, json={"status": "In Progress"}).status_code == 403
    assert client.patch("/api/incidents/1/status", headers=tech, json={"status": "Triaged"}).status_code == 409  # invalid from In Progress
    assert client.patch("/api/incidents/1/status", headers=tech, json={"status": "Resolved"}).status_code == 200


def test_state_transition_rules_and_idempotent_repeat(client, tech, facilities):
    r = client.patch("/api/incidents/1/status", headers=tech, json={"status": "Resolved", "note": "Breaker replaced"})
    assert r.status_code == 200
    first = r.json()
    assert first["status"] == "Resolved" and first["idempotent_replay"] is False
    assert first["incident"]["resolved_at"]
    # Repeating the same transition is safe.
    again = client.patch("/api/incidents/1/status", headers=tech, json={"status": "Resolved"})
    assert again.status_code == 200 and again.json()["idempotent_replay"] is True
    # Closed is reachable from Resolved, then nothing else.
    assert client.patch("/api/incidents/1/status", headers=facilities, json={"status": "Closed"}).status_code == 200
    assert client.patch("/api/incidents/1/status", headers=facilities, json={"status": "Open"}).status_code == 409
    with _db() as c:
        hist = c.execute("SELECT * FROM maintenance_history WHERE incident_id=1").fetchall()
        assert len(hist) == 1


def test_assign_unavailable_staff_is_rejected_and_needs_override(client, facilities, manager):
    assert client.put("/api/staff/4/availability", headers=facilities, json={"available": False, "reason": "sick leave"}).status_code == 200
    r = client.post("/api/incidents/1/assign", headers=facilities, json={"staff_id": 4})
    assert r.status_code == 409
    assert "unavailable" in r.json()["detail"].lower()

    ov = client.post("/api/incidents/1/override", headers=facilities, json={"action": "assign_unavailable_staff", "staff_id": 4, "reason": "Only projector specialist"})
    assert ov.status_code == 200, ov.text
    approval = ov.json()["approval"]
    assert approval["kind"] == "Override" and approval["status"] == "Pending"
    # Duplicate request returns the same pending approval.
    ov2 = client.post("/api/incidents/1/override", headers=facilities, json={"action": "assign_unavailable_staff", "staff_id": 4, "reason": "Only projector specialist"})
    assert ov2.json()["idempotent_replay"] is True

    assert client.post(f"/api/approvals/{approval['id']}", headers=facilities, json={"decision": "Approved"}).status_code == 403
    dec = client.post(f"/api/approvals/{approval['id']}", headers=manager, json={"decision": "Approved"})
    assert dec.status_code == 200, dec.text
    inc = client.get("/api/incidents/1", headers=facilities).json()
    assert inc["assigned_to"] == 4 and inc["assigned_name"] == "Fatima Khan"


def test_staff_unavailability_triggers_reassignment(client, facilities):
    r = client.put("/api/staff/1/availability", headers=facilities, json={"available": False, "reason": "medical leave"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["unchanged"] is False
    assert len(body["reassigned"]) == 1
    moved = body["reassigned"][0]
    assert moved["incident_id"] == 1 and moved["status"] == "Assigned"
    assert moved["to"] in ("Arun Das", "Suresh Babu")
    inc = client.get("/api/incidents/1", headers=facilities).json()
    assert inc["assigned_name"] == moved["to"]

    # Repeating the same availability change is a safe no-op.
    again = client.put("/api/staff/1/availability", headers=facilities, json={"available": False}).json()
    assert again["unchanged"] is True and again["reassigned"] == []

    # Bringing the technician back restores normal availability.
    back = client.put("/api/staff/1/availability", headers=facilities, json={"available": True}).json()
    assert back["staff"]["available"] is True


# --------------------------------------------------------------------------- bookings & classes

def _next_weekday(weekday: int, hour: int, minute: int = 0):
    today = datetime.now().date()
    days_ahead = (weekday - today.weekday()) % 7 or 7
    day = today + timedelta(days=days_ahead)
    return datetime(day.year, day.month, day.day, hour, minute)


def test_booking_conflict_with_class_returns_affected_classes_and_alternatives(client, student, facilities):
    # Tuesday 10:30-11:30: A-102 has CS102 10:00-11:00.
    start = _next_weekday(1, 10, 30)
    end = start + timedelta(hours=1)
    r = client.post("/api/bookings", headers=student, json={"room_code": "A-102", "title": "Study group", "start_at": start.isoformat(), "end_at": end.isoformat()})
    assert r.status_code == 409, r.text
    detail = r.json()["detail"]
    types = detail["reasons"]
    assert "class" in types
    assert any(cl["course_code"] == "CS102" for cl in detail["affected_classes"])
    assert detail["override_allowed"] is False
    alt_codes = [a["code"] for a in detail["alternatives"]]
    assert "A-102" not in alt_codes
    # Alternatives must be genuinely free: no seeded class overlaps on Tuesday 10:30.
    tuesday_busy = {"A-102"}
    assert not (set(alt_codes) & tuesday_busy)


def test_booking_success_double_booking_and_alternatives(client, student, manager, facilities):
    start = _next_weekday(5, 9, 0)   # Saturday: no classes seeded
    end = start + timedelta(hours=2)
    payload = {"room_code": "B-202", "title": "Robotics club", "start_at": start.isoformat(), "end_at": end.isoformat()}
    r1 = client.post("/api/bookings", headers=student, json={**payload, "event_key": "robotics-1"})
    assert r1.status_code == 200, r1.text
    booking = r1.json()["booking"]
    assert booking["room_code"] == "B-202" and booking["status"] == "Confirmed"
    # Same event_key returns the same booking.
    r1b = client.post("/api/bookings", headers=student, json={**payload, "event_key": "robotics-1"})
    assert r1b.json()["idempotent_replay"] is True and r1b.json()["booking"]["id"] == booking["id"]

    # Another user double-books the same room and slot.
    r2 = client.post("/api/bookings", headers=manager, json={**payload, "title": "Makeup lecture"})
    assert r2.status_code == 409
    detail = r2.json()["detail"]
    assert "booking" in detail["reasons"]
    assert detail["conflict"]["id"] == booking["id"]
    assert "B-202" not in [a["code"] for a in detail["alternatives"]]

    # Adjacent slot (no overlap) is allowed.
    adjacent = {"room_code": "B-202", "title": "Cleanup", "start_at": end.isoformat(), "end_at": (end + timedelta(hours=1)).isoformat()}
    assert client.post("/api/bookings", headers=facilities, json=adjacent).status_code == 200

    # Invalid time ranges are rejected.
    bad = {"room_code": "C-302", "title": "Bad", "start_at": end.isoformat(), "end_at": start.isoformat()}
    assert client.post("/api/bookings", headers=student, json=bad).status_code == 422


def test_booking_unavailable_room_requires_override_and_revalidates(client, student, manager, facilities):
    start = _next_weekday(5, 13, 0)  # Saturday afternoon
    end = start + timedelta(hours=1)
    payload = {"room_code": "A-101", "title": "Mock exam", "start_at": start.isoformat(), "end_at": end.isoformat(), "request_override": True}
    r = client.post("/api/bookings", headers=student, json=payload)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["override_required"] is True and body["booking"] is None
    approval = body["pending_approval"]
    assert approval["kind"] == "Override" and approval["status"] == "Pending"

    # Requester cannot approve their own request; the manager can.
    assert client.post(f"/api/approvals/{approval['id']}", headers=student, json={"decision": "Approved"}).status_code == 403
    dec = client.post(f"/api/approvals/{approval['id']}", headers=manager, json={"decision": "Approved"})
    assert dec.status_code == 200, dec.text
    bookings = client.get("/api/dashboard", headers=facilities).json()["bookings"]
    assert any(b["room_code"] == "A-101" and b["title"] == "Mock exam" for b in bookings)

    # A second override for the same slot is now invalidated because the slot is taken.
    payload2 = {**payload, "title": "Second mock"}
    r2 = client.post("/api/bookings", headers=student, json=payload2)
    body2 = r2.json()
    if body2.get("override_required"):
        approval2 = body2["pending_approval"]
        assert approval2["id"] != approval["id"]
        dec2 = client.post(f"/api/approvals/{approval2['id']}", headers=manager, json={"decision": "Approved"})
        assert dec2.status_code == 409
        assert "invalidated" in dec2.json()["detail"].lower()
    else:
        assert r2.status_code == 409


# --------------------------------------------------------------------------- stock & approvals

def test_purchase_approval_reserves_part_and_unblocks_incident(client, procurement, facilities, manager):
    # Seeded: incident 2 blocked on AP-01 (qty 0), approval 1 pending.
    assert client.post("/api/approvals/1", headers=facilities, json={"decision": "Approved"}).status_code == 403  # wrong role
    res = client.post("/api/approvals/1", headers=procurement, json={"decision": "Approved", "note": "Approved after quote check"})
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "Approved" and body["idempotent_replay"] is False

    inc = client.get("/api/incidents/2", headers=facilities).json()
    assert inc["part_reserved"] == 1
    assert inc["status"] == "Assigned"
    assert inc["blocked_reason"] == ""
    with _db() as c:
        assert c.execute("SELECT quantity FROM inventory WHERE sku='AP-01'").fetchone()[0] == 0  # received then reserved

    # Repeating the same decision is idempotent; a different decision is rejected.
    again = client.post("/api/approvals/1", headers=procurement, json={"decision": "Approved"})
    assert again.status_code == 200 and again.json()["idempotent_replay"] is True
    assert client.post("/api/approvals/1", headers=procurement, json={"decision": "Rejected"}).status_code == 409

    # Reserving again is idempotent.
    rr = client.post("/api/incidents/2/reserve-part", headers=procurement)
    assert rr.status_code == 403  # procurement has no reserve_part permission
    rr = client.post("/api/incidents/2/reserve-part", headers=facilities)
    assert rr.status_code == 200 and rr.json()["idempotent_replay"] is True


def test_self_approval_is_blocked_even_for_admin(client, admin):
    r = client.post("/api/incidents", headers=admin, json={"text": "Wi-Fi down in library, cannot connect"})
    assert r.status_code == 200
    approval = r.json()["approval"]
    assert approval["requested_by"] == "admin"
    res = client.post(f"/api/approvals/{approval['id']}", headers=admin, json={"decision": "Approved"})
    assert res.status_code == 403
    assert "separation of duties" in res.json()["detail"].lower()


def test_approval_is_invalidated_when_constraints_change(client, facilities, procurement):
    r = client.post("/api/incidents", headers=facilities, json={"text": "Wi-Fi down in library, cannot connect"})
    incident_id = r.json()["incident"]["id"]
    approval_id = r.json()["approval"]["id"]
    assert client.patch(f"/api/incidents/{incident_id}/status", headers=facilities, json={"status": "Cancelled"}).status_code == 200
    res = client.post(f"/api/approvals/{approval_id}", headers=procurement, json={"decision": "Approved"})
    assert res.status_code == 409
    assert "invalidated" in res.json()["detail"].lower()
    with _db() as c:
        row = c.execute("SELECT status FROM approvals WHERE id=?", (approval_id,)).fetchone()
        assert row["status"] == "Invalidated"
        assert c.execute("SELECT quantity FROM inventory WHERE sku='AP-01'").fetchone()[0] == 0


def test_reserve_part_blocks_when_stock_runs_out(client, facilities):
    # Make the seeded projector lamp run out, then block a projector incident on it.
    with _db() as c:
        c.execute("UPDATE inventory SET quantity=0 WHERE sku='LAMP-3'")
    r = client.post("/api/incidents", headers=facilities, json={"text": "Projector lamp is dead in C-301"})
    assert r.status_code == 200
    inc = r.json()["incident"]
    assert inc["status"] == "Blocked" and inc["required_part"] == "LAMP-3"
    assert r.json()["approval"]["amount"] == 8500


def test_repair_approval_threshold_and_roles(client, facilities, manager):
    auto = client.post("/api/incidents/1/repair-quote", headers=facilities, json={"cost": 500, "reason": "Replace switch"})
    assert auto.status_code == 200 and auto.json()["approved"] is True and auto.json()["auto_approved"] is True

    pending = client.post("/api/incidents/1/repair-quote", headers=facilities, json={"cost": 12000, "reason": "Rewire distribution board"})
    assert pending.status_code == 200
    p = pending.json()
    assert p["approved"] is False and p["approval"]["kind"] == "Repair"
    assert client.post(f"/api/approvals/{p['approval']['id']}", headers=facilities, json={"decision": "Approved"}).status_code == 403
    dec = client.post(f"/api/approvals/{p['approval']['id']}", headers=manager, json={"decision": "Approved"})
    assert dec.status_code == 200, dec.text
    inc = client.get("/api/incidents/1", headers=facilities).json()
    assert inc["repair_cost"] == 12500


def test_start_blocked_work_override(client, facilities, manager):
    ov = client.post("/api/incidents/2/override", headers=facilities, json={"action": "start_blocked_work", "reason": "Temporary hotspot approved"})
    assert ov.status_code == 200, ov.text
    approval = ov.json()["approval"]
    dec = client.post(f"/api/approvals/{approval['id']}", headers=manager, json={"decision": "Approved"})
    assert dec.status_code == 200, dec.text
    inc = client.get("/api/incidents/2", headers=facilities).json()
    assert inc["status"] == "Assigned" and "Override approved" in inc["blocked_reason"] and inc["part_reserved"] == 0
    # A second start_blocked_work override is refused because the incident is no longer blocked.
    assert client.post("/api/incidents/2/override", headers=facilities, json={"action": "start_blocked_work"}).status_code == 409


# --------------------------------------------------------------------------- SLA, notifications, analytics

def test_sla_escalation_runs_once_and_notifies(client, manager, facilities):
    past = (datetime.now().astimezone() - timedelta(hours=2)).isoformat()
    with _db() as c:
        c.execute("UPDATE incidents SET sla_due=?, escalated=0 WHERE id=2", (past,))
    first = client.post("/api/sla/run", headers=manager)
    assert first.status_code == 200
    assert [e["incident_id"] for e in first.json()["escalated"]] == [2]
    second = client.post("/api/sla/run", headers=manager)
    assert second.json()["count"] == 0
    with _db() as c:
        assert c.execute("SELECT escalated FROM incidents WHERE id=2").fetchone()[0] == 1
        events = c.execute("SELECT COUNT(*) FROM event_log WHERE event_type='sla.escalated'").fetchone()[0]
        assert events == 1
    # Student cannot trigger the SLA job.
    assert client.post("/api/sla/run", headers=client.post("/api/auth/login", json={"username": "student", "password": "student123"}).json() and {"Authorization": "Bearer " + client.post("/api/auth/login", json={"username": "student", "password": "student123"}).json()["access_token"]}).status_code == 403

    outbox = client.get("/api/integrations/outbox", headers=facilities).json()
    assert any(n["event_key"] == "sla-escalated-notify-2" for n in outbox)
    assert all(n["status"] in ("queued", "sent", "failed") for n in outbox)
    assert all(n["status"] != "sent" for n in outbox)  # no provider configured in tests


def test_outbox_is_persistent_and_never_claims_fake_delivery(client, student, facilities):
    created = client.post("/api/incidents", headers=student, json={"text": "Water leak from pipe in B-201, urgent"}).json()
    assert created["notifications"], "incident creation queues notifications"
    for n in created["notifications"]:
        assert n["status"] == "queued"
    outbox = client.get("/api/integrations/outbox", headers=facilities).json()
    assert len(outbox) >= len(created["notifications"])
    assert all(n["status"] == "queued" and n["sent_at"] is None for n in outbox)
    # Students only see notifications addressed to them.
    own = client.get("/api/integrations/outbox", headers=student).json()
    assert all(n["recipient"] == "student" for n in own)


def test_analytics_cover_sla_shortages_and_recurring_incidents(client, facilities):
    a = client.get("/api/analytics", headers=facilities).json()
    for key in ("total", "open", "resolved", "resolution_rate", "sla_overdue", "sla", "low_stock", "out_of_stock", "shortages", "staff_utilisation", "recurring", "category_counts", "source_counts"):
        assert key in a
    assert a["low_stock"] >= 2 and a["out_of_stock"] == 1
    assert any(s["sku"] == "AP-01" for s in a["shortages"])
    assert a["sla"]["compliance_pct"] is None  # nothing resolved yet
    assert {"location": "A-101", "category": "Electrical", "count": 3} in a["recurring"]
    assert a["staff_total"] == 5 and a["staff_available"] == 5
    assert a["category_counts"].get("Electrical") == 1 and a["category_counts"].get("Network") == 1

    # Resolve incident 1 on time -> SLA compliance becomes measurable.
    client.patch("/api/incidents/1/status", headers=facilities, json={"status": "Resolved"})
    a2 = client.get("/api/analytics", headers=facilities).json()
    assert a2["sla"]["resolved_total"] == 1 and a2["sla"]["compliance_pct"] == 100


# --------------------------------------------------------------------------- chat & email channels

def test_chat_intake_asks_clarification_then_creates_incident(client, student):
    r = client.post("/api/chat/sessions", headers=student)
    assert r.status_code == 201
    session_id = r.json()["session"]["id"]
    assert r.json()["messages"][0]["role"] == "assistant"

    m1 = client.post(f"/api/chat/sessions/{session_id}/messages", headers=student, json={"text": "The projector is not working"})
    assert m1.status_code == 200, m1.text
    assert m1.json()["completed"] is False
    assert any("location" in x for x in m1.json()["missing"])
    assert m1.json()["messages"][-1]["role"] == "assistant"

    m2 = client.post(f"/api/chat/sessions/{session_id}/messages", headers=student, json={"text": "It is in A-103"})
    assert m2.status_code == 200
    body = m2.json()
    assert body["completed"] is True
    inc_id = body["incident"]["id"]
    assert body["incident"]["category"] == "Projector" and body["incident"]["location"] == "A-103"

    # Extra message in a completed session does not create a second incident.
    m3 = client.post(f"/api/chat/sessions/{session_id}/messages", headers=student, json={"text": "also the fan"})
    assert m3.json()["completed"] is True and m3.json()["idempotent_replay"] is True
    with _db() as c:
        assert c.execute("SELECT COUNT(*) FROM incidents WHERE source='chat'").fetchone()[0] == 1
        assert c.execute("SELECT incident_id FROM chat_sessions WHERE id=?", (session_id,)).fetchone()[0] == inc_id

    # Another user cannot read or post in this session.
    other = login(client, "tech")
    assert client.post(f"/api/chat/sessions/{session_id}/messages", headers=other, json={"text": "hi"}).status_code == 403
    assert client.get(f"/api/chat/sessions/{session_id}", headers=other).status_code == 403


def test_inbound_email_channel_is_idempotent_and_clarifies(client, facilities):
    e1 = client.post("/api/integrations/inbound-email", headers=facilities, json={
        "sender": "hod.cse@campus.local", "subject": "Power failure in A-101",
        "body": "Sparks from the projector and power failure in A-101 before the exam.", "event_key": "mail-001",
    })
    assert e1.status_code == 200, e1.text
    body = e1.json()
    assert body["email"]["status"] == "processed"
    inc = body["incident"]
    assert inc["source"] == "email" and inc["reporter"] == "hod.cse@campus.local"
    assert inc["category"] == "Electrical" and inc["urgency"] == "Critical" and inc["location"] == "A-101"
    assert body["correlated_with"] == 1

    e2 = client.post("/api/integrations/inbound-email", headers=facilities, json={
        "sender": "hod.cse@campus.local", "subject": "Power failure in A-101",
        "body": "Sparks from the projector and power failure in A-101 before the exam.", "event_key": "mail-001",
    })
    assert e2.json()["idempotent_replay"] is True
    assert e2.json()["incident"]["id"] == inc["id"]
    with _db() as c:
        assert c.execute("SELECT COUNT(*) FROM email_inbox WHERE event_key='mail-001'").fetchone()[0] == 1

    e3 = client.post("/api/integrations/inbound-email", headers=facilities, json={
        "sender": "student@campus.local", "subject": "AC not working", "body": "The air conditioner is making noise.", "event_key": "mail-002",
    })
    assert e3.status_code == 200
    assert e3.json()["email"]["status"] == "needs_clarification"
    assert e3.json()["missing"]
    inbox = client.get("/api/inbox", headers=facilities).json()
    assert len(inbox) == 2
    assert client.post("/api/integrations/inbound-email", headers=facilities, json={"sender": "not-an-email", "body": "x"}).status_code == 422


# --------------------------------------------------------------------------- admin

def test_system_admin_role_management(client, admin, student):
    users = client.get("/api/admin/users", headers=admin)
    assert users.status_code == 200 and len(users.json()) == 6
    r = client.patch("/api/admin/users/newstudent", headers=admin, json={"role": "Technician"})
    assert r.status_code == 404
    r = client.patch("/api/admin/users/student", headers=admin, json={"role": "Technician"})
    assert r.status_code == 200 and r.json()["role"] == "Technician"
    # Existing token for that user is invalidated by the role change.
    assert client.get("/api/me", headers=student).status_code == 401
    assert client.patch("/api/admin/users/student", headers=admin, json={"role": "Wizard"}).status_code == 422
    assert client.patch("/api/admin/users/admin", headers=admin, json={"role": "Student / Faculty"}).status_code == 422
