"""Deterministic campus operations workflows: intake, assignment, bookings, stock,
approvals, SLA escalation and analytics. All business rules live here, not in the UI."""
import json
import math
import uuid
from datetime import datetime, time, timedelta, timezone

from .. import config
from ..database import connect
from .intake import extract, due_time, required_part_for
from .notifications import notify, provider_status

ACTIVE_STATUSES = ("Open", "Triaged", "Assigned", "In Progress", "Blocked")
CLOSED_STATUSES = ("Resolved", "Closed", "Cancelled")

VALID_TRANSITIONS = {
    "Open": {"Triaged", "Assigned", "Blocked", "Cancelled"},
    "Triaged": {"Assigned", "In Progress", "Blocked", "Cancelled"},
    "Assigned": {"In Progress", "Blocked", "Open", "Cancelled"},
    "In Progress": {"Blocked", "Resolved", "Assigned"},
    "Blocked": {"Assigned", "In Progress", "Cancelled"},
    "Resolved": {"Closed", "In Progress"},
    "Closed": set(),
    "Cancelled": set(),
}

# Category -> skills that qualify a technician. "General" needs no special skill.
SKILL_MAP = {
    "Electrical": ["electrical"],
    "Network": ["network", "wifi"],
    "Projector": ["projector", "computer"],
    "Plumbing": ["plumbing"],
    "Cleaning": ["cleaning"],
    "HVAC": ["hvac", "electrical"],
    "Booking": [],
    "General": [],
}


class WorkflowError(Exception):
    def __init__(self, status_code: int, detail):
        super().__init__(str(detail))
        self.status_code = status_code
        self.detail = detail


# --------------------------------------------------------------------------- helpers

def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_utc(value: str) -> datetime:
    dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt


def _parse_local(value: str) -> datetime:
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", ""))
    except ValueError:
        raise WorkflowError(422, "Use ISO date/time values, for example 2026-10-30T10:00")
    return dt.replace(tzinfo=None)


def _safe_json(text: str | None) -> dict:
    try:
        data = json.loads(text or "{}")
        return data if isinstance(data, dict) else {}
    except ValueError:
        return {}


def _log_event(c, event_key: str, event_type: str, payload: dict) -> None:
    c.execute(
        "INSERT OR IGNORE INTO event_log(event_key,event_type,payload,created_at) VALUES(?,?,?,?)",
        (event_key, event_type, json.dumps(payload), _now_iso()),
    )


def _incident_row(c, incident_id: int):
    return c.execute(
        "SELECT i.*, s.name assigned_name FROM incidents i LEFT JOIN staff s ON i.assigned_to=s.id WHERE i.id=?",
        (incident_id,),
    ).fetchone()


# --------------------------------------------------------------------------- staffing

def staff_rows(c) -> list[dict]:
    """Staff with live workload (open assigned incidents) and shift status."""
    hour = datetime.now().hour
    rows = c.execute("SELECT * FROM staff ORDER BY id").fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["workload"] = c.execute(
            "SELECT COUNT(*) n FROM incidents WHERE assigned_to=? AND status IN ('Open','Triaged','Assigned','In Progress','Blocked')",
            (r["id"],),
        ).fetchone()["n"]
        d["on_shift"] = bool(r["shift_start"] <= hour < r["shift_end"])
        d["available"] = bool(r["available"])
        out.append(d)
    return out


def recommend_staff(c, category: str, exclude_id: int | None = None):
    """Rank available technicians by skill match, shift, workload and capacity."""
    need = SKILL_MAP.get(category, [])
    best, best_score = None, None
    for s in staff_rows(c):
        if not s["available"] or s["id"] == exclude_id:
            continue
        if s["workload"] >= s["max_jobs"]:
            continue
        skills = [x.strip().lower() for x in s["skills"].split(",")]
        matches = sum(1 for n in need if any(n in sk for sk in skills))
        if need and matches == 0:
            continue
        score = matches * 10 + (4 if s["on_shift"] else 0) - s["workload"] * 3
        if best_score is None or score > best_score:
            best, best_score = s, score
    return best


def _staff_dict(c, staff_id: int) -> dict | None:
    for s in staff_rows(c):
        if s["id"] == staff_id:
            return s
    return None


# --------------------------------------------------------------------------- rooms & classes

def class_in_window(cls: dict, start: datetime | None, end: datetime | None) -> bool:
    """True when a weekly class/exam overlaps the [start, end) local time window."""
    if start is None or end is None:
        return True
    day = start.date()
    last = (end - timedelta(seconds=1)).date()
    try:
        cs_t = time.fromisoformat(cls["start_time"])
        ce_t = time.fromisoformat(cls["end_time"])
    except ValueError:
        return False
    while day <= last:
        if day.weekday() == int(cls["day_of_week"]):
            cs = datetime.combine(day, cs_t)
            ce = datetime.combine(day, ce_t)
            if cs < end and ce > start:
                return True
        day += timedelta(days=1)
    return False


def free_rooms(c, start: datetime, end: datetime, min_capacity: int = 0, exclude: str | None = None) -> list[dict]:
    out = []
    for r in c.execute("SELECT * FROM rooms WHERE available=1 ORDER BY capacity ASC, code ASC").fetchall():
        if exclude and r["code"] == exclude:
            continue
        if r["capacity"] < min_capacity:
            continue
        busy = c.execute(
            "SELECT 1 FROM bookings WHERE room_code=? AND status='Confirmed' AND start_at < ? AND end_at > ?",
            (r["code"], end.isoformat(), start.isoformat()),
        ).fetchone()
        if busy:
            continue
        classes = [dict(x) for x in c.execute("SELECT * FROM classes WHERE room_code=?", (r["code"],)).fetchall()]
        if any(class_in_window(cl, start, end) for cl in classes):
            continue
        out.append({"code": r["code"], "building": r["building"], "capacity": r["capacity"], "equipment": r["equipment"], "kind": r["kind"]})
    return out


def room_impact_data(c, code: str, start: datetime | None = None, end: datetime | None = None) -> dict:
    room = c.execute("SELECT * FROM rooms WHERE code=?", (code,)).fetchone()
    classes = [dict(r) for r in c.execute("SELECT * FROM classes WHERE room_code=? ORDER BY day_of_week, start_time", (code,)).fetchall()]
    if start is not None and end is not None:
        affected = [cl for cl in classes if class_in_window(cl, start, end)]
        alternatives = free_rooms(c, start, end, min_capacity=0, exclude=code)
    else:
        affected = classes
        min_cap = room["capacity"] if room else 0
        alternatives = [
            {"code": r["code"], "building": r["building"], "capacity": r["capacity"], "equipment": r["equipment"], "kind": r["kind"]}
            for r in c.execute("SELECT * FROM rooms WHERE available=1 AND code<>? AND capacity>=? ORDER BY capacity ASC", (code, min_cap)).fetchall()
        ]
    return {"room": dict(room) if room else None, "affected_classes": affected, "alternative_rooms": alternatives}


# --------------------------------------------------------------------------- incident intake

def _create_purchase_approval(c, incident_id: int, requested_by: str, inv_row, reason: str, now: str):
    existing = c.execute(
        "SELECT * FROM approvals WHERE incident_id=? AND kind='Purchase' AND status='Pending'", (incident_id,)
    ).fetchone()
    if existing:
        return dict(existing), False
    cur = c.execute(
        "INSERT INTO approvals(incident_id,kind,requested_by,amount,reason,status,created_at,payload) VALUES(?,?,?,?,?,?,?,?)",
        (
            incident_id, "Purchase", requested_by, float(inv_row["unit_cost"] or 0), reason, "Pending", now,
            json.dumps({"sku": inv_row["sku"], "quantity": 1}),
        ),
    )
    return dict(c.execute("SELECT * FROM approvals WHERE id=?", (cur.lastrowid,)).fetchone()), True


def create_incident_record(
    *,
    text: str,
    user: dict,
    reporter: str | None = None,
    source: str = "form",
    event_key: str | None = None,
    required_part: str | None = None,
):
    """Create an incident from free text. Returns a dict; check for "missing" before "incident"."""
    key = (event_key or "").strip() or uuid.uuid4().hex
    notes: list[tuple] = []

    with connect() as c:
        existing = c.execute("SELECT * FROM incidents WHERE event_key=?", (key,)).fetchone()
        if existing:
            return {
                "incident": dict(existing), "idempotent_replay": True, "correlated_with": None,
                "related_ids": [], "assigned_staff": None, "missing": [], "room_impact": None, "notifications": [],
            }

        room_codes = {r["code"] for r in c.execute("SELECT code FROM rooms").fetchall()}
        d = extract(text, room_codes=room_codes)
        if d["missing"]:
            return {"missing": d["missing"], "preview": d, "incident": None}

        part = (required_part or "").strip()
        if part:
            inv = c.execute("SELECT * FROM inventory WHERE sku=? OR lower(name)=lower(?)", (part, part)).fetchone()
            if not inv:
                return {"missing": [f"a valid part SKU (got '{part}')"], "preview": d, "incident": None}
            part = inv["sku"]
        else:
            part = required_part_for(text, d["category"])
            if part and not c.execute("SELECT 1 FROM inventory WHERE sku=?", (part,)).fetchone():
                part = ""

        related = c.execute(
            "SELECT * FROM incidents WHERE category=? AND location=? AND status IN ('Open','Triaged','Assigned','In Progress','Blocked') ORDER BY id DESC LIMIT 1",
            (d["category"], d["location"]),
        ).fetchone()
        related_ids = [
            r["id"] for r in c.execute(
                "SELECT id FROM incidents WHERE category=? AND location=? AND status IN ('Open','Triaged','Assigned','In Progress','Blocked') ORDER BY id DESC",
                (d["category"], d["location"]),
            ).fetchall()
        ]
        group = related["correlation_group"] if related else f"{d['location'].lower()}-{d['category'].lower()}-{uuid.uuid4().hex[:6]}"

        now = _now_iso()
        status, blocked, reserved = "Open", "", 0
        inv_row = None
        if part:
            inv_row = c.execute("SELECT * FROM inventory WHERE sku=?", (part,)).fetchone()
            if inv_row and inv_row["quantity"] > 0:
                c.execute("UPDATE inventory SET quantity=quantity-1 WHERE id=? AND quantity>0", (inv_row["id"],))
                reserved = 1
            elif inv_row:
                status = "Blocked"
                blocked = f"{inv_row['name']} ({inv_row['sku']}) out of stock; procurement approval required."

        assignee = recommend_staff(c, d["category"]) if status != "Blocked" else None
        if assignee:
            status = "Assigned"

        cur = c.execute(
            """INSERT INTO incidents
            (title,description,category,location,urgency,asset,status,reporter,assigned_to,created_at,sla_due,
             summary,correlation_group,required_part,part_reserved,blocked_reason,event_key,source)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (
                d["title"], d["text"], d["category"], d["location"], d["urgency"], d["asset"], status,
                (reporter or user["username"]).strip(), assignee["id"] if assignee else None, now,
                due_time(d["urgency"]), d["summary"], group, part, reserved, blocked, key, source,
            ),
        )
        iid = cur.lastrowid

        if status == "Blocked" and inv_row is not None:
            appr, _created = _create_purchase_approval(c, iid, user["username"], inv_row, f"{blocked}", now)
            notes.append(("email", "procurement", f"Purchase approval #{appr['id']} requested for incident #{iid}", blocked, f"purchase-requested-{key}"))

        _log_event(c, key, "incident.created", {"incident_id": iid, "group": group, "source": source, "urgency": d["urgency"]})

        room_impact = None
        if d["urgency"] == "Critical" and d["location"]:
            room = c.execute("SELECT * FROM rooms WHERE code=?", (d["location"],)).fetchone()
            if room and room["available"]:
                c.execute("UPDATE rooms SET available=0 WHERE id=?", (room["id"],))
                _log_event(c, f"room-unavailable-{iid}", "room.unavailable", {"room": d["location"], "incident_id": iid, "reason": "Critical incident"})
                room_impact = room_impact_data(c, d["location"])
                notes.append((
                    "email", "manager", f"Room {d['location']} taken out of service",
                    f"Critical incident #{iid}: {d['title']}. Affected scheduled sessions: {len(room_impact['affected_classes'])}. Alternative rooms: {', '.join(r['code'] for r in room_impact['alternative_rooms']) or 'none'}.",
                    f"room-unavailable-notify-{iid}",
                ))

        inc = dict(_incident_row(c, iid))
        appr_row = c.execute("SELECT * FROM approvals WHERE incident_id=? ORDER BY id DESC LIMIT 1", (iid,)).fetchone() if status == "Blocked" else None

    notes.insert(0, ("email", "facilities", f"CampusOps incident #{iid}: {d['urgency']}", d["summary"], f"incident-created-{key}"))
    if related:
        notes.append(("webhook", "correlation-service", "Related incident detected", f"Incident #{iid} linked to #{related['id']} in group {group}", f"correlation-{key}"))

    sent = []
    for channel, recipient, subject, body, ekey in notes:
        sent.append(notify(channel, recipient, subject, body, ekey))

    return {
        "incident": inc,
        "preview": d,
        "missing": [],
        "correlated_with": related["id"] if related else None,
        "related_ids": related_ids,
        "correlation_group": group,
        "assigned_staff": inc.get("assigned_name"),
        "approval": dict(appr_row) if appr_row else None,
        "room_impact": room_impact,
        "idempotent_replay": False,
        "notifications": [{"id": n["id"], "channel": n["channel"], "status": n["status"], "recipient": n["recipient"]} for n in sent],
    }


def preview_intake(text: str, exclude_id: int | None = None) -> dict:
    with connect() as c:
        room_codes = {r["code"] for r in c.execute("SELECT code FROM rooms").fetchall()}
        d = extract(text, room_codes=room_codes)
        rows = c.execute(
            """SELECT id,title,category,location,status,correlation_group FROM incidents
               WHERE category=? AND location=? AND status IN ('Open','Triaged','Assigned','In Progress','Blocked')
               ORDER BY id DESC LIMIT 5""",
            (d["category"], d["location"]),
        ).fetchall()
    d["possible_duplicates"] = [dict(x) for x in rows]
    d["required_part"] = required_part_for(text, d["category"])
    return d


# --------------------------------------------------------------------------- incident updates

def change_status(incident_id: int, user: dict, new_status: str, note: str = ""):
    notes: list[tuple] = []
    error: WorkflowError | None = None
    with connect() as c:
        i = _incident_row(c, incident_id)
        if not i:
            raise WorkflowError(404, "Incident not found")
        if user["role"] == "Technician":
            staff_row = c.execute("SELECT id FROM staff WHERE username=?", (user["username"],)).fetchone()
            if not staff_row or i["assigned_to"] != staff_row["id"]:
                raise WorkflowError(403, "Technicians can only update incidents assigned to them.")
        if new_status == i["status"]:
            return {"ok": True, "incident_id": incident_id, "status": new_status, "idempotent_replay": True}
        if new_status not in VALID_TRANSITIONS.get(i["status"], set()):
            raise WorkflowError(409, f"Invalid transition {i['status']} -> {new_status}")

        now = _now_iso()
        resolved_at = i["resolved_at"]
        if new_status in ("Resolved", "Closed"):
            resolved_at = now
        elif i["status"] in ("Resolved", "Closed"):
            resolved_at = None
        c.execute("UPDATE incidents SET status=?, resolved_at=? WHERE id=?", (new_status, resolved_at, incident_id))
        _log_event(c, f"status-{incident_id}-{uuid.uuid4().hex[:8]}", "incident.status_changed", {"incident_id": incident_id, "from": i["status"], "to": new_status, "actor": user["username"], "note": note})
        notes.append(("email", i["reporter"], f"Incident #{incident_id} status changed", f"{i['status']} -> {new_status}. {note}".strip(), f"status-notify-{incident_id}-{uuid.uuid4().hex[:8]}"))

        if new_status in ("Resolved", "Closed"):
            # Keep a permanent maintenance record once per incident.
            if not c.execute("SELECT 1 FROM maintenance_history WHERE incident_id=?", (incident_id,)).fetchone():
                c.execute(
                    "INSERT INTO maintenance_history(room_code,category,description,action,cost,resolved_at,incident_id) VALUES(?,?,?,?,?,?,?)",
                    (i["location"], i["category"], i["title"], f"Resolved via incident #{incident_id} ({i['urgency']})", float(i["repair_cost"] or 0), now, incident_id),
                )
            # Restore a room taken out of service by this critical incident.
            if i["location"]:
                room = c.execute("SELECT * FROM rooms WHERE code=?", (i["location"],)).fetchone()
                if room and not room["available"] and i["urgency"] == "Critical":
                    other = c.execute(
                        "SELECT id FROM incidents WHERE location=? AND urgency='Critical' AND id<>? AND status IN ('Open','Triaged','Assigned','In Progress','Blocked')",
                        (i["location"], incident_id),
                    ).fetchone()
                    if not other:
                        c.execute("UPDATE rooms SET available=1 WHERE id=?", (room["id"],))
                        _log_event(c, f"room-restored-{incident_id}", "room.restored", {"room": i["location"], "incident_id": incident_id})
                        notes.append(("email", "facilities", f"Room {i['location']} returned to service", f"Critical incident #{incident_id} is {new_status}. The room is available again.", f"room-restored-notify-{incident_id}"))

    sent = [notify(*n) for n in notes]
    with connect() as c:
        updated = dict(_incident_row(c, incident_id))
    return {
        "ok": True, "incident_id": incident_id, "status": new_status,
        "incident": updated,
        "idempotent_replay": False,
        "notifications": [{"id": n["id"], "channel": n["channel"], "status": n["status"], "recipient": n["recipient"]} for n in sent],
    }


def assign_staff(incident_id: int, user: dict, staff_id: int | None):
    with connect() as c:
        i = _incident_row(c, incident_id)
        if not i:
            raise WorkflowError(404, "Incident not found")
        if i["status"] in ("Closed", "Cancelled"):
            raise WorkflowError(409, f"Cannot change assignment of a {i['status']} incident")
        s = c.execute("SELECT * FROM staff WHERE id=?", (staff_id,)).fetchone() if staff_id else None
        if staff_id and not s:
            raise WorkflowError(404, "Staff member not found")
        if s and not s["available"]:
            raise WorkflowError(409, f"{s['name']} is unavailable. Choose another technician or request an override approval.")
        if s and s["id"] == i["assigned_to"]:
            return {"ok": True, "assigned_to": s["name"], "incident": dict(i), "unchanged": True}
        new_status = i["status"]
        if s and new_status in ("Open", "Triaged"):
            new_status = "Assigned"
        if not s and new_status == "Assigned":
            new_status = "Open"
        c.execute("UPDATE incidents SET assigned_to=?, status=? WHERE id=?", (s["id"] if s else None, new_status, incident_id))
        _log_event(c, f"assign-{incident_id}-{uuid.uuid4().hex[:8]}", "incident.assigned", {"incident_id": incident_id, "from_staff": i["assigned_to"], "to_staff": s["id"] if s else None, "actor": user["username"], "status": new_status})
    notify("webhook", "assignment-service", f"Incident #{incident_id} assignment changed", f"Assigned to {s['name'] if s else 'unassigned'} by {user['username']}.")
    with connect() as c:
        updated = dict(_incident_row(c, incident_id))
    return {"ok": True, "assigned_to": s["name"] if s else None, "status": new_status, "incident": updated}


def reserve_part(incident_id: int, user: dict):
    error: WorkflowError | None = None
    approval = None
    created = False
    with connect() as c:
        i = _incident_row(c, incident_id)
        if not i:
            raise WorkflowError(404, "Incident not found")
        if user["role"] == "Technician":
            staff_row = c.execute("SELECT id FROM staff WHERE username=?", (user["username"],)).fetchone()
            if not staff_row or i["assigned_to"] != staff_row["id"]:
                raise WorkflowError(403, "Technicians can only reserve parts for incidents assigned to them.")
        if not i["required_part"]:
            raise WorkflowError(400, "No part is linked to this incident")
        if i["part_reserved"]:
            return {"ok": True, "reserved": i["required_part"], "idempotent_replay": True}
        if i["status"] in CLOSED_STATUSES and i["status"] != "Blocked":
            raise WorkflowError(409, f"Incident is {i['status']}; parts cannot be reserved")
        p = c.execute("SELECT * FROM inventory WHERE sku=? OR lower(name)=lower(?)", (i["required_part"], i["required_part"])).fetchone()
        now = _now_iso()
        if not p or p["quantity"] <= 0:
            reason = f"{p['name'] if p else i['required_part']} ({i['required_part']}) out of stock; procurement approval required."
            if i["status"] != "Blocked":
                if "Blocked" in VALID_TRANSITIONS.get(i["status"], set()):
                    c.execute("UPDATE incidents SET status='Blocked', blocked_reason=? WHERE id=?", (reason, incident_id))
                else:
                    c.execute("UPDATE incidents SET blocked_reason=? WHERE id=?", (reason, incident_id))
                _log_event(c, f"blocked-{incident_id}-{uuid.uuid4().hex[:8]}", "incident.blocked", {"incident_id": incident_id, "reason": reason})
            if p is not None:
                approval, created = _create_purchase_approval(c, incident_id, user["username"], p, reason, now)
            error = WorkflowError(
                409,
                f"{p['name'] if p else i['required_part']} is out of stock. Incident #{incident_id} is blocked"
                + (f" and purchase approval #{approval['id']} is pending." if approval else "."),
            )
        else:
            c.execute("UPDATE inventory SET quantity=quantity-1 WHERE id=? AND quantity>0", (p["id"],))
            new_status = i["status"]
            if i["status"] == "Blocked":
                new_status = "Assigned" if i["assigned_to"] else "Open"
            c.execute("UPDATE incidents SET part_reserved=1, blocked_reason='', status=? WHERE id=?", (new_status, incident_id))
            _log_event(c, f"part-reserved-{incident_id}", "part.reserved", {"incident_id": incident_id, "sku": p["sku"], "actor": user["username"]})
    if error:
        if created and approval:
            notify("email", "procurement", f"Purchase approval #{approval['id']} requested for incident #{incident_id}", approval["reason"], f"purchase-requested-{approval['id']}")
        raise error
    with connect() as c:
        updated = dict(_incident_row(c, incident_id))
    return {"ok": True, "reserved": p["sku"], "status": updated["status"], "incident": updated}


# --------------------------------------------------------------------------- bookings

def create_booking_record(
    *, user: dict, room_code: str, title: str, start_at: str, end_at: str,
    requester: str | None = None, request_override: bool = False, event_key: str | None = None,
):
    title = " ".join((title or "").split())
    if not title:
        raise WorkflowError(422, "Booking purpose is required")
    if len(title) > 120:
        raise WorkflowError(422, "Booking purpose must be 120 characters or fewer")
    start = _parse_local(start_at)
    end = _parse_local(end_at)
    if end <= start:
        raise WorkflowError(422, "End time must be after start time")
    if end - start > timedelta(hours=12):
        raise WorkflowError(422, "Bookings longer than 12 hours are not allowed")
    requester = (requester or user["username"]).strip()

    with connect() as c:
        if event_key:
            prior = c.execute("SELECT * FROM bookings WHERE event_key=?", (event_key,)).fetchone()
            if prior:
                return {"booking": dict(prior), "idempotent_replay": True, "override_required": False}

        room = c.execute("SELECT * FROM rooms WHERE code=?", (room_code,)).fetchone()
        if not room:
            raise WorkflowError(404, "Unknown room")

        conflict = c.execute(
            "SELECT * FROM bookings WHERE room_code=? AND status='Confirmed' AND start_at < ? AND end_at > ?",
            (room_code, end.isoformat(), start.isoformat()),
        ).fetchone()
        classes = [dict(r) for r in c.execute("SELECT * FROM classes WHERE room_code=?", (room_code,)).fetchall()]
        affected = [cl for cl in classes if class_in_window(cl, start, end)]
        reasons = []
        if not room["available"]:
            reasons.append("room_unavailable")
        if conflict:
            reasons.append("booking")
        if affected:
            reasons.append("class")

        approval_payload = {
            "action": "book_room", "room_code": room_code, "title": title,
            "start_at": start.isoformat(), "end_at": end.isoformat(), "requester": requester,
        }

        if reasons:
            alternatives = free_rooms(c, start, end, min_capacity=0, exclude=room_code)
            if request_override and "class" not in reasons:
                pending = None
                for a in c.execute("SELECT * FROM approvals WHERE kind='Override' AND status='Pending'").fetchall():
                    p = _safe_json(a["payload"])
                    if p.get("action") == "book_room" and p.get("room_code") == room_code and p.get("start_at") == start.isoformat() and p.get("end_at") == end.isoformat():
                        pending = dict(a)
                        break
                idem = pending is not None
                if pending is None:
                    cur = c.execute(
                        "INSERT INTO approvals(incident_id,kind,requested_by,amount,reason,status,created_at,payload) VALUES(?,?,?,?,?,?,?,?)",
                        (None, "Override", user["username"], 0, f"Book {room_code} for '{title}' although the room is unavailable or busy ({', '.join(reasons)})", "Pending", _now_iso(), json.dumps(approval_payload)),
                    )
                    pending = dict(c.execute("SELECT * FROM approvals WHERE id=?", (cur.lastrowid,)).fetchone())
                    _log_event(c, f"override-booking-{pending['id']}", "override.requested", {"approval_id": pending["id"], "action": "book_room", "room_code": room_code, "actor": user["username"]})
                result = {"booking": None, "pending_approval": pending, "override_required": True, "affected_classes": affected, "alternatives": alternatives, "idempotent_replay": idem}
            else:
                labels = {"room_unavailable": f"Room {room_code} is currently out of service", "booking": f"Room {room_code} is already booked for this slot", "class": f"Room {room_code} has a scheduled class or exam in this slot"}
                result = None
                error = WorkflowError(409, {
                    "message": "; ".join(labels[r] for r in reasons) + ".",
                    "conflict_type": reasons[0],
                    "reasons": reasons,
                    "room_available": bool(room["available"]),
                    "conflict": dict(conflict) if conflict else None,
                    "affected_classes": affected,
                    "alternatives": alternatives,
                    "override_allowed": "class" not in reasons,
                })
        else:
            cur = c.execute(
                "INSERT INTO bookings(room_code,title,requester,start_at,end_at,status,created_at,event_key) VALUES(?,?,?,?,?,'Confirmed',?,?)",
                (room_code, title, requester, start.isoformat(), end.isoformat(), _now_iso(), event_key),
            )
            booking = dict(c.execute("SELECT * FROM bookings WHERE id=?", (cur.lastrowid,)).fetchone())
            _log_event(c, f"booking-{booking['id']}", "booking.created", {"booking_id": booking["id"], "room_code": room_code, "actor": user["username"]})
            result = {"booking": booking, "idempotent_replay": False, "override_required": False}

    if reasons:
        if request_override and result.get("pending_approval"):
            a = result["pending_approval"]
            if not result["idempotent_replay"]:
                notify("email", "manager", f"Override approval #{a['id']} requested", f"{user['name']} requests to book {room_code} for '{title}'. Reason: {', '.join(reasons)}.", f"override-booking-requested-{a['id']}")
            return result
        raise error

    notify("email", requester, "Room booking confirmed", f"{room_code}: {title} from {start.isoformat()} to {end.isoformat()}.", f"booking-{result['booking']['id']}")
    return result


# --------------------------------------------------------------------------- parts, repairs, overrides, approvals

def request_repair(incident_id: int, user: dict, cost: float, reason: str):
    if not (0 < cost <= 10_000_000):
        raise WorkflowError(422, "Repair cost must be greater than 0 and at most 10,000,000")
    reason = " ".join((reason or "").split()) or f"Repair for incident #{incident_id}"
    auto = cost < config.REPAIR_APPROVAL_THRESHOLD
    with connect() as c:
        i = _incident_row(c, incident_id)
        if not i:
            raise WorkflowError(404, "Incident not found")
        if i["status"] in CLOSED_STATUSES:
            raise WorkflowError(409, f"Incident is {i['status']}; a repair cannot be requested")
        if auto:
            c.execute("UPDATE incidents SET repair_cost = repair_cost + ? WHERE id=?", (cost, incident_id))
            _log_event(c, f"repair-auto-{incident_id}-{uuid.uuid4().hex[:8]}", "repair.auto_approved", {"incident_id": incident_id, "amount": cost, "actor": user["username"]})
            result = {"approved": True, "auto_approved": True, "amount": cost, "threshold": config.REPAIR_APPROVAL_THRESHOLD, "approval": None, "idempotent_replay": False}
        else:
            existing = c.execute("SELECT * FROM approvals WHERE incident_id=? AND kind='Repair' AND status='Pending'", (incident_id,)).fetchone()
            if existing:
                result = {"approved": False, "auto_approved": False, "amount": existing["amount"], "threshold": config.REPAIR_APPROVAL_THRESHOLD, "approval": dict(existing), "idempotent_replay": True}
            else:
                cur = c.execute(
                    "INSERT INTO approvals(incident_id,kind,requested_by,amount,reason,status,created_at,payload) VALUES(?,?,?,?,?,?,?,?)",
                    (incident_id, "Repair", user["username"], cost, reason, "Pending", _now_iso(), json.dumps({"incident_id": incident_id})),
                )
                appr = dict(c.execute("SELECT * FROM approvals WHERE id=?", (cur.lastrowid,)).fetchone())
                _log_event(c, f"repair-requested-{appr['id']}", "repair.requested", {"approval_id": appr["id"], "incident_id": incident_id, "amount": cost, "actor": user["username"]})
                result = {"approved": False, "auto_approved": False, "amount": cost, "threshold": config.REPAIR_APPROVAL_THRESHOLD, "approval": appr, "idempotent_replay": False}
    if auto:
        notify("email", i["reporter"], f"Repair approved for incident #{incident_id}", f"Repair costing {cost} was approved automatically (below the {config.REPAIR_APPROVAL_THRESHOLD} approval threshold).", f"repair-auto-{incident_id}-{uuid.uuid4().hex[:8]}")
    elif not result["idempotent_replay"]:
        approver_recipient = "manager" if user["username"] != "manager" else "facilities"
        notify("email", approver_recipient, f"Repair approval #{result['approval']['id']} requested", f"{user['name']} requests approval for a repair costing {cost} on incident #{incident_id}: {reason}", f"repair-requested-{result['approval']['id']}")
    return result


def request_override(incident_id: int, user: dict, action: str, staff_id: int | None, reason: str):
    if action not in ("start_blocked_work", "assign_unavailable_staff"):
        raise WorkflowError(422, "action must be 'start_blocked_work' or 'assign_unavailable_staff'")
    reason = " ".join((reason or "").split()) or f"Override requested for incident #{incident_id}"
    with connect() as c:
        i = _incident_row(c, incident_id)
        if not i:
            raise WorkflowError(404, "Incident not found")
        if i["status"] in CLOSED_STATUSES:
            raise WorkflowError(409, f"Incident is {i['status']}; an override is not needed")
        payload: dict = {"action": action, "incident_id": incident_id}
        if action == "start_blocked_work":
            if i["status"] != "Blocked":
                raise WorkflowError(409, f"Incident #{incident_id} is not blocked (status: {i['status']}); no override is needed")
        else:
            s = c.execute("SELECT * FROM staff WHERE id=?", (staff_id,)).fetchone() if staff_id else None
            if not s:
                raise WorkflowError(422, "staff_id of an existing technician is required for this override")
            if s["available"]:
                raise WorkflowError(409, f"{s['name']} is available now; assign the incident normally")
            payload["staff_id"] = s["id"]
        for a in c.execute("SELECT * FROM approvals WHERE incident_id=? AND kind='Override' AND status='Pending'", (incident_id,)).fetchall():
            if _safe_json(a["payload"]) == payload:
                return {"approval": dict(a), "idempotent_replay": True}
        cur = c.execute(
            "INSERT INTO approvals(incident_id,kind,requested_by,amount,reason,status,created_at,payload) VALUES(?,?,?,?,?,?,?,?)",
            (incident_id, "Override", user["username"], 0, reason, "Pending", _now_iso(), json.dumps(payload)),
        )
        appr = dict(c.execute("SELECT * FROM approvals WHERE id=?", (cur.lastrowid,)).fetchone())
        _log_event(c, f"override-requested-{appr['id']}", "override.requested", {"approval_id": appr["id"], "incident_id": incident_id, "action": action, "actor": user["username"]})
    approver_recipient = "manager" if user["username"] != "manager" else "facilities"
    notify("email", approver_recipient, f"Override approval #{appr['id']} requested", f"{user['name']} requests an override for incident #{incident_id}: {reason}", f"override-requested-{appr['id']}")
    return {"approval": appr, "idempotent_replay": False}


def _execute_approval(c, a: dict, user: dict, now: str):
    """Revalidate constraints, then execute an approved request. Returns (ok, message)."""
    kind = a["kind"]
    payload = _safe_json(a["payload"])
    inc = _incident_row(c, a["incident_id"]) if a["incident_id"] else None

    if kind == "Purchase":
        sku = payload.get("sku") or (inc["required_part"] if inc else "")
        qty = int(payload.get("quantity", 1) or 1)
        if not sku:
            return False, "The approval is not linked to a spare part."
        if inc is not None and inc["status"] in CLOSED_STATUSES:
            return False, f"Incident #{inc['id']} is already {inc['status']}; the purchase is no longer needed."
        if inc is not None and inc["part_reserved"]:
            return False, f"The part is already reserved for incident #{inc['id']}."
        inv = c.execute("SELECT * FROM inventory WHERE sku=?", (sku,)).fetchone()
        if not inv:
            return False, f"Part {sku} no longer exists in inventory."
        if inc is not None and inv["quantity"] >= qty:
            return False, f"{inv['name']} is already in stock; reserve the part instead of purchasing it."
        c.execute("UPDATE inventory SET quantity=quantity+? WHERE sku=?", (qty, sku))
        if inc is not None:
            c.execute("UPDATE inventory SET quantity=quantity-1 WHERE sku=? AND quantity>0", (sku,))
            new_status = inc["status"]
            if inc["status"] == "Blocked":
                new_status = "Assigned" if inc["assigned_to"] else "Open"
            c.execute("UPDATE incidents SET part_reserved=1, blocked_reason='', status=? WHERE id=?", (new_status, inc["id"]))
            _log_event(c, f"purchase-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "sku": sku, "incident_id": inc["id"], "reserved": True})
            return True, f"Purchase approved. {inv['name']} received and reserved for incident #{inc['id']}."
        _log_event(c, f"purchase-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "sku": sku})
        return True, f"Purchase approved. Stock for {inv['name']} increased by {qty}."

    if kind == "Repair":
        if not inc:
            return False, "The linked incident no longer exists."
        if inc["status"] in CLOSED_STATUSES:
            return False, f"Incident #{inc['id']} is already {inc['status']}; the repair approval is no longer needed."
        c.execute("UPDATE incidents SET repair_cost = repair_cost + ? WHERE id=?", (a["amount"], inc["id"]))
        _log_event(c, f"repair-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "incident_id": inc["id"], "amount": a["amount"]})
        return True, f"Repair costing {a['amount']} approved for incident #{inc['id']}."

    if kind == "Override":
        action = payload.get("action")
        if action == "start_blocked_work":
            if not inc:
                return False, "The linked incident no longer exists."
            if inc["status"] != "Blocked":
                return False, f"Incident #{inc['id']} is no longer blocked (status: {inc['status']})."
            new_status = "Assigned" if inc["assigned_to"] else "Open"
            c.execute("UPDATE incidents SET status=?, blocked_reason=? WHERE id=?", (new_status, "Override approved: work may proceed without the reserved part.", inc["id"]))
            _log_event(c, f"override-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "incident_id": inc["id"], "action": action, "status": new_status})
            return True, f"Override approved. Incident #{inc['id']} moved from Blocked to {new_status}."
        if action == "assign_unavailable_staff":
            if not inc:
                return False, "The linked incident no longer exists."
            if inc["status"] in CLOSED_STATUSES:
                return False, f"Incident #{inc['id']} is already {inc['status']}."
            s = c.execute("SELECT * FROM staff WHERE id=?", (payload.get("staff_id"),)).fetchone()
            if not s:
                return False, "The technician no longer exists."
            if s["available"]:
                return False, f"{s['name']} is now available; no override is needed. Use normal assignment."
            new_status = "Assigned" if inc["status"] in ("Open", "Triaged") else inc["status"]
            c.execute("UPDATE incidents SET assigned_to=?, status=? WHERE id=?", (s["id"], new_status, inc["id"]))
            _log_event(c, f"override-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "incident_id": inc["id"], "action": action, "staff_id": s["id"]})
            return True, f"Override approved. Incident #{inc['id']} assigned to {s['name']} although marked unavailable."
        if action == "book_room":
            room = c.execute("SELECT * FROM rooms WHERE code=?", (payload.get("room_code"),)).fetchone()
            if not room:
                return False, "The room no longer exists."
            try:
                start = _parse_local(payload.get("start_at", ""))
                end = _parse_local(payload.get("end_at", ""))
            except WorkflowError:
                return False, "The booking times in this request are invalid."
            if end <= start:
                return False, "The booking times in this request are invalid."
            conflict = c.execute(
                "SELECT id FROM bookings WHERE room_code=? AND status='Confirmed' AND start_at < ? AND end_at > ?",
                (room["code"], end.isoformat(), start.isoformat()),
            ).fetchone()
            if conflict:
                return False, f"Room {room['code']} is now booked by booking #{conflict['id']} for this slot."
            classes = [dict(r) for r in c.execute("SELECT * FROM classes WHERE room_code=?", (room["code"],)).fetchall()]
            clash = [cl for cl in classes if class_in_window(cl, start, end)]
            if clash:
                return False, f"Room {room['code']} now has a scheduled class ({clash[0]['course_code']}) in this slot."
            cur = c.execute(
                "INSERT INTO bookings(room_code,title,requester,start_at,end_at,status,created_at,event_key) VALUES(?,?,?,?,?,'Confirmed',?,?)",
                (room["code"], payload.get("title") or "Approved booking", payload.get("requester") or user["username"], start.isoformat(), end.isoformat(), now, f"override-booking-{a['id']}"),
            )
            booking = dict(c.execute("SELECT * FROM bookings WHERE id=?", (cur.lastrowid,)).fetchone())
            _log_event(c, f"override-executed-{a['id']}", "approval.executed", {"approval_id": a["id"], "action": action, "booking_id": booking["id"], "room_code": room["code"]})
            return True, f"Override approved. Room {room['code']} booked for '{booking['title']}'."
        return False, f"Unknown override action '{action}'."

    return False, f"Unknown approval kind '{kind}'."


def decide_approval(approval_id: int, user: dict, decision: str, note: str = ""):
    normalized = {"approve": "Approved", "approved": "Approved", "reject": "Rejected", "rejected": "Rejected"}.get(
        (decision or "").strip().lower()
    )
    if not normalized:
        raise WorkflowError(422, "Decision must be 'Approved' or 'Rejected'")
    note = " ".join((note or "").split())[:500]
    notes: list[tuple] = []
    error: WorkflowError | None = None

    with connect() as c:
        a = c.execute("SELECT * FROM approvals WHERE id=?", (approval_id,)).fetchone()
        if not a:
            raise WorkflowError(404, "Approval not found")
        a = dict(a)
        if a["status"] != "Pending":
            if a["status"] == normalized and a["decided_by"] == user["username"]:
                return {"ok": True, "approval_id": approval_id, "status": a["status"], "idempotent_replay": True, "message": f"Approval #{approval_id} was already {a['status']}."}
            raise WorkflowError(409, f"Approval #{approval_id} is already {a['status']} and cannot be changed.")
        if a["requested_by"] == user["username"]:
            raise WorkflowError(403, "Separation of duties: the requester cannot approve their own request.")

        now = _now_iso()
        if normalized == "Rejected":
            c.execute("UPDATE approvals SET status='Rejected', decided_by=?, decided_at=?, note=? WHERE id=?", (user["username"], now, note, approval_id))
            _log_event(c, f"approval-{approval_id}-rejected", "approval.decided", {"approval_id": approval_id, "decision": "Rejected", "actor": user["username"]})
            notes.append(("email", a["requested_by"], f"Approval #{approval_id} rejected", note or a["reason"], f"approval-{approval_id}-Rejected"))
            result = {"ok": True, "approval_id": approval_id, "status": "Rejected", "idempotent_replay": False}
        else:
            ok, message = _execute_approval(c, a, user, now)
            if not ok:
                c.execute("UPDATE approvals SET status='Invalidated', decided_by=?, decided_at=?, note=? WHERE id=?", (user["username"], now, message[:500], approval_id))
                _log_event(c, f"approval-{approval_id}-invalidated", "approval.invalidated", {"approval_id": approval_id, "reason": message, "actor": user["username"]})
                notes.append(("email", a["requested_by"], f"Approval #{approval_id} could not be executed", f"Constraints changed before execution: {message}", f"approval-{approval_id}-Invalidated"))
                error = WorkflowError(409, f"Approval #{approval_id} was invalidated because constraints changed: {message}")
                result = None
            else:
                c.execute("UPDATE approvals SET status='Approved', decided_by=?, decided_at=?, note=?, executed=1 WHERE id=?", (user["username"], now, (note or message)[:500], approval_id))
                _log_event(c, f"approval-{approval_id}-approved", "approval.decided", {"approval_id": approval_id, "decision": "Approved", "actor": user["username"], "result": message})
                notes.append(("email", a["requested_by"], f"Approval #{approval_id} approved", message, f"approval-{approval_id}-Approved"))
                payload = _safe_json(a["payload"])
                if a["kind"] == "Override" and payload.get("action") == "book_room":
                    pending_b = c.execute(
                        "SELECT * FROM bookings WHERE event_key=?", (f"override-booking-{approval_id}",)
                    ).fetchone()
                    if pending_b:
                        notes.append(("email", pending_b["requester"], "Room booking confirmed", f"{pending_b['room_code']}: {pending_b['title']} (override approved by {user['username']}).", f"booking-{pending_b['id']}"))
                if a["kind"] == "Override" and payload.get("action") == "assign_unavailable_staff":
                    notes.append(("webhook", "assignment-service", f"Incident #{a['incident_id']} assignment changed", f"Override approved by {user['username']}: {message}", f"override-assign-notify-{approval_id}"))
                result = {"ok": True, "approval_id": approval_id, "status": "Approved", "idempotent_replay": False, "message": message, "approval": dict(c.execute("SELECT * FROM approvals WHERE id=?", (approval_id,)).fetchone())}

    sent = [notify(*n) for n in notes]
    if error:
        raise error
    result["notifications"] = [{"id": n["id"], "channel": n["channel"], "status": n["status"], "recipient": n["recipient"]} for n in sent]
    return result


# --------------------------------------------------------------------------- staffing / room availability

def set_staff_availability(staff_id: int, available: bool, actor: dict, reason: str = ""):
    notes: list[tuple] = []
    with connect() as c:
        s = c.execute("SELECT * FROM staff WHERE id=?", (staff_id,)).fetchone()
        if not s:
            raise WorkflowError(404, "Staff member not found")
        if bool(s["available"]) == bool(available):
            return {"ok": True, "unchanged": True, "staff": _staff_dict(c, staff_id), "reassigned": []}
        c.execute("UPDATE staff SET available=? WHERE id=?", (1 if available else 0, staff_id))
        reassigned = []
        if not available:
            active = c.execute(
                "SELECT * FROM incidents WHERE assigned_to=? AND status IN ('Triaged','Assigned','In Progress') ORDER BY id",
                (staff_id,),
            ).fetchall()
            for inc in active:
                replacement = recommend_staff(c, inc["category"], exclude_id=staff_id)
                if replacement:
                    c.execute("UPDATE incidents SET assigned_to=?, status='Assigned' WHERE id=?", (replacement["id"], inc["id"]))
                    reassigned.append({"incident_id": inc["id"], "title": inc["title"], "from": s["name"], "to": replacement["name"], "status": "Assigned"})
                    notes.append(("email", replacement["username"] or "facilities", f"Incident #{inc['id']} reassigned to {replacement['name']}", f"{s['name']} is unavailable ({reason or 'no reason given'}). Incident #{inc['id']} ({inc['title']}, {inc['location']}) was reassigned from {inc['status']} to Assigned.", f"reassign-{staff_id}-{inc['id']}-{replacement['id']}-{uuid.uuid4().hex[:6]}"))
                else:
                    c.execute("UPDATE incidents SET assigned_to=NULL, status='Open' WHERE id=?", (inc["id"],))
                    reassigned.append({"incident_id": inc["id"], "title": inc["title"], "from": s["name"], "to": None, "status": "Open"})
                    notes.append(("email", "facilities", f"Incident #{inc['id']} needs a technician", f"{s['name']} is unavailable and no replacement technician is free. Incident #{inc['id']} ({inc['title']}, {inc['location']}) returned to the unassigned queue.", f"reassign-none-{staff_id}-{inc['id']}-{uuid.uuid4().hex[:6]}"))
            if reassigned:
                notes.append(("email", "manager", f"{s['name']} marked unavailable — {len(reassigned)} incident(s) reassigned", f"Reason: {reason or 'not given'}. " + "; ".join(f"#{r['incident_id']} -> {r['to'] or 'unassigned'}" for r in reassigned), f"staff-unavailable-{staff_id}-{uuid.uuid4().hex[:6]}"))
        _log_event(c, f"staff-availability-{staff_id}-{uuid.uuid4().hex[:8]}", "staff.availability_changed", {"staff_id": staff_id, "available": bool(available), "actor": actor["username"], "reason": reason, "reassigned": reassigned})
        staff = _staff_dict(c, staff_id)
    sent = [notify(*n) for n in notes]
    return {"ok": True, "unchanged": False, "staff": staff, "reassigned": reassigned, "notifications": [{"id": n["id"], "channel": n["channel"], "status": n["status"], "recipient": n["recipient"]} for n in sent]}


def set_room_availability(code: str, available: bool, actor: dict, reason: str = ""):
    with connect() as c:
        room = c.execute("SELECT * FROM rooms WHERE code=?", (code,)).fetchone()
        if not room:
            raise WorkflowError(404, "Room not found")
        if bool(room["available"]) == bool(available):
            impact = {"affected_classes": [], "alternative_rooms": []} if available else room_impact_data(c, code)
            return {"ok": True, "unchanged": True, "room": dict(room), **impact}
        c.execute("UPDATE rooms SET available=? WHERE code=?", (1 if available else 0, code))
        impact = {"affected_classes": [], "alternative_rooms": []} if available else room_impact_data(c, code)
        _log_event(c, f"room-availability-{code}-{uuid.uuid4().hex[:8]}", "room.availability_changed", {"room_code": code, "available": bool(available), "actor": actor["username"], "reason": reason, "affected_classes": len(impact["affected_classes"])})
        room_now = dict(c.execute("SELECT * FROM rooms WHERE code=?", (code,)).fetchone())
    if not available:
        notify("email", "facilities", f"Room {code} taken out of service", f"Reason: {reason or 'not given'}. Affected scheduled sessions: {len(impact['affected_classes'])}.", f"room-out-{code}-{uuid.uuid4().hex[:6]}")
    else:
        notify("email", "facilities", f"Room {code} returned to service", f"Marked available by {actor['username']}. Reason: {reason or 'not given'}.", f"room-in-{code}-{uuid.uuid4().hex[:6]}")
    return {"ok": True, "unchanged": False, "room": room_now, **impact}


# --------------------------------------------------------------------------- SLA escalation

def run_sla_escalations() -> list[dict]:
    now = datetime.now(timezone.utc)
    escalated: list[dict] = []
    with connect() as c:
        rows = c.execute(
            "SELECT * FROM incidents WHERE escalated=0 AND status IN ('Open','Triaged','Assigned','In Progress','Blocked')"
        ).fetchall()
        for i in rows:
            try:
                due = _parse_utc(i["sla_due"])
            except ValueError:
                continue
            if due < now:
                c.execute("UPDATE incidents SET escalated=1 WHERE id=?", (i["id"],))
                _log_event(c, f"sla-escalated-{i['id']}", "sla.escalated", {"incident_id": i["id"], "urgency": i["urgency"], "sla_due": i["sla_due"], "status": i["status"]})
                escalated.append({"incident_id": i["id"], "title": i["title"], "location": i["location"], "urgency": i["urgency"], "status": i["status"], "sla_due": i["sla_due"]})
    for e in escalated:
        notify("email", "manager", f"SLA breached: incident #{e['incident_id']} ({e['urgency']})", f"'{e['title']}' at {e['location']} passed its SLA due time ({e['sla_due']}) and is still {e['status']}.", f"sla-escalated-notify-{e['incident_id']}")
        notify("email", "facilities", f"SLA escalation: incident #{e['incident_id']}", f"Incident #{e['incident_id']} ({e['title']}) breached its {e['urgency']} SLA.", f"sla-escalated-facilities-{e['incident_id']}")
    return escalated


# --------------------------------------------------------------------------- analytics & dashboard

def _sla_overdue(inc: dict, now: datetime) -> bool:
    if inc["status"] not in ACTIVE_STATUSES:
        return False
    try:
        return _parse_utc(inc["sla_due"]) < now
    except ValueError:
        return False


def compute_analytics(c, incidents: list[dict] | None = None) -> dict:
    now = datetime.now(timezone.utc)
    if incidents is None:
        incidents = [dict(r) for r in c.execute("SELECT * FROM incidents ORDER BY id").fetchall()]
    active = [i for i in incidents if i["status"] in ACTIVE_STATUSES]
    resolved = [i for i in incidents if i["status"] in ("Resolved", "Closed")]
    overdue = [i for i in active if _sla_overdue(i, now)]
    on_time = 0
    durations = []
    for i in resolved:
        try:
            done = _parse_utc(i["resolved_at"] or i["created_at"])
            due = _parse_utc(i["sla_due"])
            created = _parse_utc(i["created_at"])
            if done <= due:
                on_time += 1
            durations.append(max(0.0, (done - created).total_seconds() / 3600))
        except ValueError:
            pass
    stock = [dict(r) for r in c.execute("SELECT * FROM inventory ORDER BY quantity ASC, sku").fetchall()]
    staff = staff_rows(c)
    util = round(sum(min(100, s["workload"] / max(1, s["max_jobs"]) * 100) for s in staff) / max(1, len(staff)))

    # Recurring issues: repeat incidents plus maintenance history for the same room + category.
    pair_counts: dict[tuple, int] = {}
    for i in incidents:
        key = (i["location"], i["category"])
        pair_counts[key] = pair_counts.get(key, 0) + 1
    history_rows = c.execute("SELECT room_code, category FROM maintenance_history").fetchall()
    for h in history_rows:
        key = (h["room_code"], h["category"])
        pair_counts[key] = pair_counts.get(key, 0) + 1
    recurring = [
        {"location": loc, "category": cat, "count": n}
        for (loc, cat), n in sorted(pair_counts.items(), key=lambda kv: (-kv[1], kv[0]))
        if n >= 2 and "TOTAL" not in (loc or "").upper()
    ]

    def _cat_sort(item):
        return (-item[1], item[0])

    category_counts = {}
    for i in incidents:
        category_counts[i["category"]] = category_counts.get(i["category"], 0) + 1
    source_counts = {}
    for i in incidents:
        src = i.get("source") or "form"
        source_counts[src] = source_counts.get(src, 0) + 1

    total = len(incidents)
    return {
        "total": total,
        "open": len(active),
        "resolved": len(resolved),
        "resolution_rate": round(len(resolved) * 100 / total) if total else 0,
        "sla_overdue": len(overdue),
        "escalated": sum(1 for i in incidents if i.get("escalated")),
        "sla": {
            "active": len(active),
            "overdue": len(overdue),
            "resolved_total": len(resolved),
            "resolved_on_time": on_time,
            "compliance_pct": round(on_time * 100 / len(resolved)) if resolved else None,
            "compliance_window": "resolved on or before SLA due time",
        },
        "avg_resolution_hours": round(sum(durations) / len(durations), 1) if durations else None,
        "low_stock": sum(1 for s in stock if s["quantity"] <= s["reorder_level"]),
        "out_of_stock": sum(1 for s in stock if s["quantity"] <= 0),
        "shortages": [
            {"sku": s["sku"], "name": s["name"], "quantity": s["quantity"], "reorder_level": s["reorder_level"]}
            for s in stock if s["quantity"] <= s["reorder_level"]
        ],
        "staff_utilisation": util,
        "staff_available": sum(1 for s in staff if s["available"]),
        "staff_total": len(staff),
        "recurring": recurring,
        "category_counts": dict(sorted(category_counts.items(), key=_cat_sort)),
        "source_counts": source_counts,
        "repair_spend": round(sum(float(i.get("repair_cost") or 0) for i in incidents), 2),
    }


def build_dashboard(user: dict) -> dict:
    run_sla_escalations()
    now = datetime.now(timezone.utc)
    role = user["role"]
    with connect() as c:
        all_incidents = [
            dict(r) for r in c.execute(
                """SELECT i.*, s.name assigned_name FROM incidents i LEFT JOIN staff s ON i.assigned_to=s.id
                   ORDER BY CASE i.urgency WHEN 'Critical' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END, i.id DESC"""
            ).fetchall()
        ]
        all_rooms = [dict(r) for r in c.execute("SELECT * FROM rooms ORDER BY code").fetchall()]
        all_classes = [dict(r) for r in c.execute("SELECT * FROM classes ORDER BY day_of_week, start_time").fetchall()]
        all_bookings = [dict(r) for r in c.execute("SELECT * FROM bookings ORDER BY start_at DESC LIMIT 50").fetchall()]
        all_approvals = [dict(r) for r in c.execute("SELECT * FROM approvals ORDER BY id DESC").fetchall()]
        all_notifications = [dict(r) for r in c.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT 50").fetchall()]
        all_inventory = [dict(r) for r in c.execute("SELECT * FROM inventory ORDER BY quantity ASC, sku").fetchall()]
        all_staff = staff_rows(c)
        emails = [dict(r) for r in c.execute("SELECT * FROM email_inbox ORDER BY id DESC LIMIT 50").fetchall()]
        history = [dict(r) for r in c.execute("SELECT * FROM maintenance_history ORDER BY resolved_at DESC LIMIT 25").fetchall()]

        if role == "Student / Faculty":
            scope = "own"
            incidents = [i for i in all_incidents if i["reporter"] == user["username"]]
            bookings = [b for b in all_bookings if b["requester"] == user["username"]]
            approvals = []
            inventory = []
            staff = []
            notifications = [n for n in all_notifications if n["recipient"] == user["username"]][:8]
            emails = []
            history = []
            analytics = compute_scoped_analytics(incidents, now)
        elif role == "Technician":
            scope = "assigned"
            my = c.execute("SELECT id FROM staff WHERE username=?", (user["username"],)).fetchone()
            my_id = my["id"] if my else None
            incidents = [i for i in all_incidents if i["assigned_to"] == my_id]
            bookings = []
            approvals = []
            inventory = all_inventory
            staff = all_staff
            notifications = []
            emails = []
            history = []
            analytics = compute_scoped_analytics(incidents, now)
        else:
            scope = "all"
            incidents = all_incidents
            bookings = all_bookings
            approvals = all_approvals
            inventory = all_inventory
            staff = all_staff
            notifications = all_notifications[:12]
            emails = emails
            analytics = compute_analytics(c, all_incidents)

        for i in incidents:
            i["sla_overdue"] = _sla_overdue(i, now)
        counts: dict[str, int] = {}
        for i in incidents:
            counts[i["status"]] = counts.get(i["status"], 0) + 1

    return {
        "scope": scope,
        "role": role,
        "counts": counts,
        "incidents": incidents,
        "inventory": inventory,
        "staff": staff,
        "bookings": bookings,
        "approvals": approvals,
        "notifications": notifications,
        "rooms": all_rooms,
        "classes": all_classes,
        "emails": emails,
        "history": history,
        "analytics": analytics,
        "integrations": provider_status(),
        "generated_at": now.isoformat(),
    }


def compute_scoped_analytics(incidents: list[dict], now: datetime) -> dict:
    """Limited metrics for Student/Faculty and Technician roles (no campus-wide data)."""
    active = [i for i in incidents if i["status"] in ACTIVE_STATUSES]
    resolved = [i for i in incidents if i["status"] in ("Resolved", "Closed")]
    total = len(incidents)
    return {
        "total": total,
        "open": len(active),
        "resolved": len(resolved),
        "resolution_rate": round(len(resolved) * 100 / total) if total else 0,
        "sla_overdue": sum(1 for i in active if _sla_overdue(i, now)),
        "escalated": sum(1 for i in incidents if i.get("escalated")),
        "sla": {"active": len(active), "overdue": sum(1 for i in active if _sla_overdue(i, now)), "resolved_total": len(resolved), "resolved_on_time": None, "compliance_pct": None, "compliance_window": "not available for this role"},
        "avg_resolution_hours": None,
        "low_stock": 0,
        "out_of_stock": 0,
        "shortages": [],
        "staff_utilisation": 0,
        "staff_available": 0,
        "staff_total": 0,
        "recurring": [],
        "category_counts": {},
        "source_counts": {},
        "repair_spend": 0,
        "scoped": True,
    }


# --------------------------------------------------------------------------- chat & inbound email

def _chat_state(c, session_id: int) -> dict:
    s = c.execute("SELECT * FROM chat_sessions WHERE id=?", (session_id,)).fetchone()
    msgs = [dict(m) for m in c.execute("SELECT id, role, content, created_at FROM chat_messages WHERE session_id=? ORDER BY id", (session_id,)).fetchall()]
    out = {"session": dict(s), "messages": msgs}
    if s and s["incident_id"]:
        inc = _incident_row(c, s["incident_id"])
        out["incident"] = dict(inc) if inc else None
    return out


def start_chat(user: dict) -> dict:
    now = _now_iso()
    with connect() as c:
        cur = c.execute("INSERT INTO chat_sessions(username,status,draft,created_at,updated_at) VALUES(?,?,?,?,?)", (user["username"], "open", "", now, now))
        sid = cur.lastrowid
        greeting = "Hi! Describe the campus issue in your own words (what is wrong and which room or building). For example: 'The projector is not working in A-102'."
        c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (sid, "assistant", greeting, now))
        state = _chat_state(c, sid)
    state.update({"completed": False, "missing": [], "question": greeting, "idempotent_replay": False})
    return state


def chat_message(session_id: int, user: dict, text: str) -> dict:
    text = " ".join((text or "").split())
    if not text:
        raise WorkflowError(422, "Message cannot be empty")
    if len(text) > 2000:
        raise WorkflowError(422, "Message must be 2000 characters or fewer")
    now = _now_iso()
    with connect() as c:
        s = c.execute("SELECT * FROM chat_sessions WHERE id=?", (session_id,)).fetchone()
        if not s:
            raise WorkflowError(404, "Chat session not found")
        if s["username"] != user["username"]:
            raise WorkflowError(403, "This chat session belongs to another user")
        if s["status"] == "completed":
            c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "user", text, now))
            c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "assistant", "This chat already created an incident. Start a new chat to report something else.", now))
            state = _chat_state(c, session_id)
            state.update({"completed": True, "missing": [], "question": "Already completed.", "idempotent_replay": True})
            return state
        draft = (f"{s['draft']} {text}".strip() if s["draft"] else text)
        c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "user", text, now))
        room_codes = {r["code"] for r in c.execute("SELECT code FROM rooms").fetchall()}
        d = extract(draft, room_codes=room_codes)
        if d["missing"]:
            question = "I still need: " + "; ".join(d["missing"]) + ". Could you add that?"
            c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "assistant", question, now))
            c.execute("UPDATE chat_sessions SET draft=?, updated_at=? WHERE id=?", (draft[:2000], now, session_id))
            state = _chat_state(c, session_id)
            state.update({"completed": False, "missing": d["missing"], "question": question, "preview": {k: d[k] for k in ("category", "location", "urgency", "asset", "summary")}, "idempotent_replay": False})
            return state
        c.execute("UPDATE chat_sessions SET draft=?, updated_at=? WHERE id=?", (draft[:2000], now, session_id))

    result = create_incident_record(text=draft, user=user, reporter=user["username"], source="chat", event_key=f"chat-{session_id}")
    with connect() as c:
        if result.get("missing"):
            question = "I still need: " + "; ".join(result["missing"]) + "."
            c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "assistant", question, _now_iso()))
            state = _chat_state(c, session_id)
            state.update({"completed": False, "missing": result["missing"], "question": question, "idempotent_replay": False})
            return state
        inc = result["incident"]
        reply = (
            f"Logged incident #{inc['id']}: {inc['urgency']} {inc['category']} issue at {inc['location']}. "
            f"Status: {inc['status']}."
            + (f" Assigned to {result['assigned_staff']}." if result.get("assigned_staff") else "")
            + (f" Linked to related incident #{result['correlated_with']}." if result.get("correlated_with") else "")
            + (" The required part is out of stock, so a purchase approval was requested." if inc["status"] == "Blocked" else "")
            + " Notifications are queued/processed according to the configured providers; check the Activity tab."
        )
        c.execute("INSERT INTO chat_messages(session_id,role,content,created_at) VALUES(?,?,?,?)", (session_id, "assistant", reply, _now_iso()))
        c.execute("UPDATE chat_sessions SET status='completed', incident_id=?, draft=?, updated_at=? WHERE id=?", (inc["id"], draft[:2000], _now_iso(), session_id))
        state = _chat_state(c, session_id)
    state.update({"completed": True, "missing": [], "question": reply, "correlated_with": result.get("correlated_with"), "assigned_staff": result.get("assigned_staff"), "idempotent_replay": result.get("idempotent_replay", False), "notifications": result.get("notifications", [])})
    return state


def submit_inbound_email(*, sender: str, subject: str, body: str, user: dict, event_key: str | None = None):
    sender = (sender or "").strip()
    subject = " ".join((subject or "").split())[:200]
    body = (body or "").strip()
    if not sender or "@" not in sender:
        raise WorkflowError(422, "sender must be an email address")
    if not (subject or body):
        raise WorkflowError(422, "subject or body is required")
    if len(body) > 4000:
        raise WorkflowError(422, "body must be 4000 characters or fewer")
    key = (event_key or "").strip() or uuid.uuid4().hex
    with connect() as c:
        existing = c.execute("SELECT * FROM email_inbox WHERE event_key=?", (key,)).fetchone()
        if existing:
            inc = _incident_row(c, existing["incident_id"]) if existing["incident_id"] else None
            return {"email": dict(existing), "incident": dict(inc) if inc else None, "idempotent_replay": True, "missing": [], "correlated_with": None}
        cur = c.execute(
            "INSERT INTO email_inbox(event_key,sender,subject,body,received_at,status) VALUES(?,?,?,?,?,?)",
            (key, sender, subject, body, _now_iso(), "processing"),
        )
        eid = cur.lastrowid

    text = f"{subject}. {body}".strip() if subject else body
    result = create_incident_record(text=text, user=user, reporter=sender, source="email", event_key=f"inbound-email-{key}")
    with connect() as c:
        if result.get("missing"):
            message = "Needs clarification: " + "; ".join(result["missing"])
            c.execute("UPDATE email_inbox SET status='needs_clarification', message=? WHERE id=?", (message, eid))
        else:
            inc = result["incident"]
            message = f"Created incident #{inc['id']}" + (f" (correlated with #{result['correlated_with']})" if result.get("correlated_with") else "")
            c.execute("UPDATE email_inbox SET processed=1, status='processed', incident_id=?, message=? WHERE id=?", (inc["id"], message, eid))
        row = dict(c.execute("SELECT * FROM email_inbox WHERE id=?", (eid,)).fetchone())
    return {
        "email": row,
        "incident": result.get("incident"),
        "missing": result.get("missing", []),
        "correlated_with": result.get("correlated_with"),
        "assigned_staff": result.get("assigned_staff"),
        "idempotent_replay": result.get("idempotent_replay", False),
        "notifications": result.get("notifications", []),
    }
