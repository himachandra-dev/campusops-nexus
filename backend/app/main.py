"""CampusOps Nexus API — FastAPI application.

Business rules (permissions, stock, scheduling, approvals) are deterministic and
enforced here on the server. See services/workflows.py for the workflow logic.
"""
import logging
import time
from datetime import datetime, timezone
from typing import Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config, security
from .database import connect, init_db
from .services import workflows
from .services.intake import sla_hours
from .services.notifications import notify, provider_status
from .services.workflows import WorkflowError

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("campusops")

if config.SECRET_IS_EPHEMERAL:
    log.warning("CAMPUSOPS_SECRET is not set. Using the development signing secret; set it before any shared deployment.")

# Used to equalise login timing when a username does not exist (prevents user enumeration).
_DUMMY_PASSWORD_HASH = security.hash_password("campusops-dummy-password-for-timing")

init_db()

app = FastAPI(
    title="CampusOps Nexus API",
    version="2.0.0",
    description="Intelligent campus operations: intake, assignment, bookings, inventory, approvals and SLA tracking.",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?|https://[a-z0-9-]+\.agent37\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def log_requests(request: Request, call_next):
    started = time.time()
    response = await call_next(request)
    duration_ms = int((time.time() - started) * 1000)
    if request.url.path.startswith("/api/"):
        log.info("%s %s -> %s (%d ms)", request.method, request.url.path, response.status_code, duration_ms)
    return response


@app.exception_handler(WorkflowError)
async def workflow_error_handler(_request: Request, exc: WorkflowError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


# --------------------------------------------------------------------------- auth

AUTHORITY_BY_ROLE = {
    "Student / Faculty": "REPORTER · VIEW OWN REQUESTS",
    "Technician": "FIELD OPERATIONS · UPDATE ASSIGNED WORK",
    "Department Manager": "DEPARTMENT AUTHORITY · ASSIGN, REPAIR & OVERRIDES",
    "Facilities Administrator": "FACILITIES AUTHORITY · CAMPUS OPERATIONS",
    "Procurement Approver": "FINANCIAL AUTHORITY · PURCHASE APPROVALS",
    "System Administrator": "SYSTEM AUTHORITY · FULL ADMINISTRATION",
}

ROLE_PERMS = {
    "Student / Faculty": {"read_dashboard", "create_incident", "create_booking"},
    "Technician": {"read_dashboard", "read_assigned", "update_incident", "reserve_part", "view_resources"},
    "Department Manager": {
        "read_dashboard", "read_all", "update_incident", "assign_incident", "request_repair", "approve_repair",
        "request_override", "approve_override", "create_incident", "create_booking", "manage_staff",
        "manage_rooms", "run_sla", "view_analytics", "view_resources",
    },
    "Facilities Administrator": {
        "read_dashboard", "read_all", "create_incident", "update_incident", "assign_incident", "reserve_part",
        "request_purchase", "request_repair", "approve_repair", "request_override", "approve_override",
        "manage_staff", "manage_rooms", "create_booking", "run_sla", "view_analytics", "view_resources",
    },
    "Procurement Approver": {"read_dashboard", "read_all", "approve_purchase", "view_analytics", "view_resources"},
    "System Administrator": {"*"},
}

APPROVAL_PERMISSION = {"Purchase": "approve_purchase", "Repair": "approve_repair", "Override": "approve_override"}

# Intake channels supported by services/workflows.py (form, chat session, simulated email).
INTAKE_CHANNELS = ["Form", "Chat", "Simulated email"]


class SignupPayload(BaseModel):
    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9_.-]+$")
    password: str = Field(min_length=8, max_length=128)
    name: str = Field(min_length=2, max_length=80)


class LoginPayload(BaseModel):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=128)


class IncidentIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    event_key: Optional[str] = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9_.:-]*$")
    required_part: Optional[str] = Field(default=None, max_length=40)


class TransitionIn(BaseModel):
    status: str = Field(min_length=1, max_length=30)
    note: str = Field(default="", max_length=500)


class AssignIn(BaseModel):
    staff_id: Optional[int] = None


class BookingIn(BaseModel):
    room_code: str = Field(min_length=1, max_length=20)
    title: str = Field(min_length=1, max_length=120)
    start_at: str = Field(min_length=1, max_length=40)
    end_at: str = Field(min_length=1, max_length=40)
    request_override: bool = False
    event_key: Optional[str] = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9_.:-]*$")


class RepairIn(BaseModel):
    cost: float = Field(gt=0, le=10_000_000)
    reason: str = Field(default="", max_length=300)


class OverrideIn(BaseModel):
    action: str = Field(min_length=1, max_length=40)
    staff_id: Optional[int] = None
    reason: str = Field(default="", max_length=300)


class ApprovalIn(BaseModel):
    decision: str = Field(min_length=1, max_length=20)
    note: str = Field(default="", max_length=500)


class AvailabilityIn(BaseModel):
    available: bool
    reason: str = Field(default="", max_length=300)


class EmailIn(BaseModel):
    sender: str = Field(min_length=3, max_length=120)
    subject: str = Field(default="", max_length=200)
    body: str = Field(default="", max_length=4000)
    event_key: Optional[str] = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9_.:-]*$")


class ChatMessageIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)


class AdminUserPatch(BaseModel):
    role: Optional[str] = None
    email: Optional[str] = Field(default=None, max_length=120)


def require(user: dict, permission: str) -> None:
    perms = ROLE_PERMS.get(user["role"], set())
    if "*" not in perms and permission not in perms:
        raise HTTPException(403, f"Role '{user['role']}' cannot perform '{permission}'.")


def has_perm(user: dict, permission: str) -> bool:
    perms = ROLE_PERMS.get(user["role"], set())
    return "*" in perms or permission in perms


def current_user(request: Request, authorization: str = Header(default="")) -> dict:
    if not authorization.startswith("Bearer "):
        raise HTTPException(401, "Sign in required. Provide a valid bearer token.")
    token = authorization[7:].strip()
    try:
        claims = security.decode_token(token)
    except ValueError:
        raise HTTPException(401, "Session is invalid or expired. Please sign in again.")
    with connect() as c:
        row = c.execute("SELECT * FROM users WHERE username=?", (claims["sub"],)).fetchone()
        if not row:
            raise HTTPException(401, "Account is no longer available.")
        if int(claims.get("tv", 0)) != int(row["token_version"] or 0):
            raise HTTPException(401, "Session is no longer valid. Please sign in again.")
        if c.execute("SELECT 1 FROM revoked_tokens WHERE jti=?", (claims["jti"],)).fetchone():
            raise HTTPException(401, "Session was signed out. Please sign in again.")
    user = dict(row)
    user["_jti"] = claims["jti"]
    user["_exp"] = int(claims.get("exp", 0))
    return user


def _public_user(user: dict) -> dict:
    return {
        "username": user["username"], "name": user["name"], "role": user["role"],
        "email": user.get("email"), "authority": AUTHORITY_BY_ROLE.get(user["role"], "LIMITED ACCESS"),
        "permissions": sorted(ROLE_PERMS.get(user["role"], set())),
    }


# --------------------------------------------------------------------------- auth routes

@app.post("/api/auth/signup", status_code=201)
def signup(payload: SignupPayload):
    """Create a standard Student / Faculty account. Privileged roles stay administrator-assigned."""
    username = payload.username.strip().lower()
    name = " ".join(payload.name.split())
    if len(name) < 2:
        raise HTTPException(422, "Please enter your full name.")
    encoded = security.hash_password(payload.password)
    try:
        with connect() as c:
            c.execute(
                "INSERT INTO users(username,password,role,name,created_at) VALUES(?,?,?,?,?)",
                (username, encoded, "Student / Faculty", name, datetime.now(timezone.utc).isoformat()),
            )
    except Exception as exc:
        if "UNIQUE" in str(exc).upper():
            raise HTTPException(409, "That username is already registered. Choose another.")
        raise
    return {"created": True, "username": username, "role": "Student / Faculty", "message": "Account created. Sign in with your new credentials."}


@app.post("/api/auth/login")
def login(payload: LoginPayload, request: Request):
    username = payload.username.strip().lower()
    client = request.client.host if request.client else "unknown"
    throttle_key = security.login_throttle_key(username, client)
    client_key = security.login_client_key(client)
    try:
        security.check_login_throttle(throttle_key, client_key)
    except RuntimeError:
        raise HTTPException(429, "Too many failed sign-in attempts. Try again in a few minutes.")
    with connect() as c:
        u = c.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        if not u:
            security.verify_password(_DUMMY_PASSWORD_HASH, payload.password)
        if not u or not security.verify_password(u["password"], payload.password):
            security.record_login_failure(throttle_key, client_key)
            raise HTTPException(401, "Incorrect username or password.")
        if not security.is_hashed(u["password"]):
            c.execute("UPDATE users SET password=? WHERE id=?", (security.hash_password(payload.password), u["id"]))
    security.clear_login_failures(throttle_key)
    token = security.issue_token(u["username"], int(u["token_version"] or 0))
    return {
        "authenticated": True, "access_token": token, "token_type": "bearer",
        "username": u["username"], "name": u["name"], "role": u["role"],
        "authority": AUTHORITY_BY_ROLE.get(u["role"], "LIMITED ACCESS"),
        "permissions": sorted(ROLE_PERMS.get(u["role"], set())),
        "expires_in": config.TOKEN_TTL_SECONDS,
    }


@app.post("/api/auth/logout")
def logout(user: dict = Depends(current_user)):
    with connect() as c:
        c.execute("INSERT OR IGNORE INTO revoked_tokens(jti, expires_at) VALUES(?,?)", (user["_jti"], user["_exp"]))
        c.execute("DELETE FROM revoked_tokens WHERE expires_at < ?", (int(time.time()),))
    return {"ok": True, "message": "Signed out."}


@app.get("/api/me")
def me(user: dict = Depends(current_user)):
    return _public_user(user)


# --------------------------------------------------------------------------- health & reads

@app.get("/api/health")
def health():
    try:
        with connect() as c:
            c.execute("SELECT 1").fetchone()
        db_state = "ok"
    except Exception as exc:  # pragma: no cover - defensive
        db_state = f"error: {exc}"
    return {"status": "ok" if db_state == "ok" else "degraded", "database": db_state, "integrations": provider_status(),
            "time": datetime.now(timezone.utc).isoformat()}


@app.get("/")
def root():
    return {"name": "CampusOps Nexus API", "version": app.version, "docs": "/docs", "health": "/api/health"}


@app.get("/api/dashboard")
def dashboard(user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    data = workflows.build_dashboard(user)
    data["me"] = _public_user(user)
    return data


@app.get("/api/analytics")
def analytics(user: dict = Depends(current_user)):
    require(user, "view_analytics")
    workflows.run_sla_escalations()
    with connect() as c:
        data = workflows.compute_analytics(c)
    data["generated_at"] = datetime.now(timezone.utc).isoformat()
    return data


def _scoped_incidents(c, user: dict) -> list[dict]:
    rows = [dict(r) for r in c.execute("SELECT i.*, s.name assigned_name FROM incidents i LEFT JOIN staff s ON i.assigned_to=s.id ORDER BY i.id DESC").fetchall()]
    perms = ROLE_PERMS.get(user["role"], set())
    if "*" in perms or "read_all" in perms:
        return rows
    if user["role"] == "Technician":
        my = c.execute("SELECT id FROM staff WHERE username=?", (user["username"],)).fetchone()
        return [r for r in rows if my and r["assigned_to"] == my["id"]]
    return [r for r in rows if r["reporter"] == user["username"]]


@app.get("/api/incidents")
def list_incidents(user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    with connect() as c:
        return _scoped_incidents(c, user)


@app.get("/api/incidents/{incident_id}")
def get_incident(incident_id: int, user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    with connect() as c:
        for r in _scoped_incidents(c, user):
            if r["id"] == incident_id:
                return r
    raise HTTPException(404, "Incident not found")


@app.get("/api/rooms")
def list_rooms(user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    with connect() as c:
        rooms = [dict(r) for r in c.execute("SELECT * FROM rooms ORDER BY code").fetchall()]
        classes = [dict(r) for r in c.execute("SELECT * FROM classes ORDER BY day_of_week, start_time").fetchall()]
    for r in rooms:
        r["available"] = bool(r["available"])
    return {"rooms": rooms, "classes": classes}


@app.get("/api/rooms/{code}/impact")
def room_impact(code: str, start_at: Optional[str] = Query(default=None), end_at: Optional[str] = Query(default=None), user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    with connect() as c:
        if not c.execute("SELECT 1 FROM rooms WHERE code=?", (code,)).fetchone():
            raise HTTPException(404, "Room not found")
        start = workflows._parse_local(start_at) if start_at else None
        end = workflows._parse_local(end_at) if end_at else None
        if (start is None) != (end is None):
            raise HTTPException(422, "Provide both start_at and end_at, or neither")
        if start is not None and end is not None and end <= start:
            raise HTTPException(422, "End time must be after start time")
        return workflows.room_impact_data(c, code, start, end)


# --------------------------------------------------------------------------- intake & incidents

@app.post("/api/intake/preview")
def preview(body: IncidentIn, user: dict = Depends(current_user)):
    require(user, "create_incident")
    return workflows.preview_intake(body.text)


@app.post("/api/incidents")
def create_incident(body: IncidentIn, user: dict = Depends(current_user)):
    require(user, "create_incident")
    result = workflows.create_incident_record(
        text=body.text, user=user, reporter=user["username"], source="form",
        event_key=body.event_key, required_part=body.required_part,
    )
    if result.get("missing"):
        raise HTTPException(422, {"message": "Please clarify missing details before submitting.", "missing": result["missing"], "preview": result.get("preview")})
    return result


@app.patch("/api/incidents/{incident_id}/status")
def transition(incident_id: int, body: TransitionIn, user: dict = Depends(current_user)):
    require(user, "update_incident")
    return workflows.change_status(incident_id, user, body.status.strip(), body.note)


@app.post("/api/incidents/{incident_id}/assign")
def assign(incident_id: int, body: AssignIn, user: dict = Depends(current_user)):
    require(user, "assign_incident")
    return workflows.assign_staff(incident_id, user, body.staff_id)


@app.post("/api/incidents/{incident_id}/reserve-part")
def reserve_part(incident_id: int, user: dict = Depends(current_user)):
    require(user, "reserve_part")
    return workflows.reserve_part(incident_id, user)


@app.post("/api/incidents/{incident_id}/repair-quote")
def repair_quote(incident_id: int, body: RepairIn, user: dict = Depends(current_user)):
    require(user, "request_repair")
    return workflows.request_repair(incident_id, user, body.cost, body.reason)


@app.post("/api/incidents/{incident_id}/override")
def request_override(incident_id: int, body: OverrideIn, user: dict = Depends(current_user)):
    require(user, "request_override")
    return workflows.request_override(incident_id, user, body.action, body.staff_id, body.reason)


# --------------------------------------------------------------------------- bookings

@app.post("/api/bookings")
def create_booking(body: BookingIn, user: dict = Depends(current_user)):
    require(user, "create_booking")
    return workflows.create_booking_record(
        user=user, room_code=body.room_code.strip(), title=body.title,
        start_at=body.start_at, end_at=body.end_at,
        request_override=body.request_override, event_key=body.event_key,
    )


# --------------------------------------------------------------------------- staff & rooms management

@app.put("/api/staff/{staff_id}/availability")
def staff_availability(staff_id: int, body: AvailabilityIn, user: dict = Depends(current_user)):
    require(user, "manage_staff")
    return workflows.set_staff_availability(staff_id, body.available, user, body.reason)


@app.post("/api/rooms/{code}/availability")
def room_availability(code: str, body: AvailabilityIn, user: dict = Depends(current_user)):
    require(user, "manage_rooms")
    return workflows.set_room_availability(code, body.available, user, body.reason)


# --------------------------------------------------------------------------- approvals

@app.post("/api/approvals/{approval_id}")
def decide_approval(approval_id: int, body: ApprovalIn, user: dict = Depends(current_user)):
    with connect() as c:
        a = c.execute("SELECT id, kind FROM approvals WHERE id=?", (approval_id,)).fetchone()
    if not a:
        raise HTTPException(404, "Approval not found")
    require(user, APPROVAL_PERMISSION.get(a["kind"], "approve_purchase"))
    return workflows.decide_approval(approval_id, user, body.decision, body.note)


# --------------------------------------------------------------------------- integrations & outbox

@app.get("/api/integrations/outbox")
def outbox(user: dict = Depends(current_user)):
    require(user, "read_dashboard")
    with connect() as c:
        rows = [dict(r) for r in c.execute("SELECT * FROM notifications ORDER BY id DESC LIMIT 100").fetchall()]
    if not has_perm(user, "read_all"):
        rows = [r for r in rows if r["recipient"] == user["username"]]
    return rows


@app.get("/api/events")
def events(user: dict = Depends(current_user)):
    require(user, "view_analytics")
    with connect() as c:
        return [dict(r) for r in c.execute("SELECT * FROM event_log ORDER BY id DESC LIMIT 100").fetchall()]


@app.get("/api/inbox")
def inbox(user: dict = Depends(current_user)):
    require(user, "read_all")
    with connect() as c:
        return [dict(r) for r in c.execute("SELECT * FROM email_inbox ORDER BY id DESC LIMIT 100").fetchall()]


@app.post("/api/integrations/inbound-email")
def inbound_email(body: EmailIn, user: dict = Depends(current_user)):
    """Simulated inbound email channel. Idempotent on event_key."""
    require(user, "create_incident")
    return workflows.submit_inbound_email(sender=body.sender, subject=body.subject, body=body.body, user=user, event_key=body.event_key)


# --------------------------------------------------------------------------- chat intake

@app.post("/api/chat/sessions", status_code=201)
def create_chat_session(user: dict = Depends(current_user)):
    require(user, "create_incident")
    return workflows.start_chat(user)


@app.get("/api/chat/sessions/{session_id}")
def get_chat_session(session_id: int, user: dict = Depends(current_user)):
    require(user, "create_incident")
    with connect() as c:
        state = workflows._chat_state(c, session_id)
    if not state.get("session"):
        raise HTTPException(404, "Chat session not found")
    if state["session"]["username"] != user["username"]:
        raise HTTPException(403, "This chat session belongs to another user")
    return state


@app.post("/api/chat/sessions/{session_id}/messages")
def post_chat_message(session_id: int, body: ChatMessageIn, user: dict = Depends(current_user)):
    require(user, "create_incident")
    return workflows.chat_message(session_id, user, body.text)


# --------------------------------------------------------------------------- SLA & admin

@app.post("/api/sla/run")
def run_sla(user: dict = Depends(current_user)):
    require(user, "run_sla")
    escalated = workflows.run_sla_escalations()
    return {"escalated": escalated, "count": len(escalated)}


@app.get("/api/admin/users")
def admin_users(user: dict = Depends(current_user)):
    require(user, "manage_users")
    with connect() as c:
        rows = c.execute("SELECT id, username, role, name, email, created_at FROM users ORDER BY id").fetchall()
    return [dict(r) for r in rows]


@app.patch("/api/admin/users/{username}")
def admin_update_user(username: str, body: AdminUserPatch, user: dict = Depends(current_user)):
    require(user, "manage_users")
    with connect() as c:
        target = c.execute("SELECT * FROM users WHERE username=?", (username.strip().lower(),)).fetchone()
        if not target:
            raise HTTPException(404, "User not found")
        if body.role is not None:
            if body.role not in ROLE_PERMS:
                raise HTTPException(422, f"Unknown role '{body.role}'. Valid roles: {', '.join(ROLE_PERMS)}")
            if target["username"] == user["username"] and body.role != target["role"]:
                raise HTTPException(422, "You cannot remove your own System Administrator role.")
            c.execute("UPDATE users SET role=?, token_version=token_version+1 WHERE id=?", (body.role, target["id"]))
        if body.email is not None:
            email = body.email.strip()
            if email and ("@" not in email or " " in email):
                raise HTTPException(422, "Email address is invalid.")
            c.execute("UPDATE users SET email=? WHERE id=?", (email or None, target["id"]))
        updated = c.execute("SELECT id, username, role, name, email, created_at FROM users WHERE id=?", (target["id"],)).fetchone()
    return dict(updated)


@app.get("/api/public/summary")
def public_summary():
    """Public, read-only facts for the landing and sign-in screens.

    Everything here is read from the live database or from server constants, so the
    public page never shows hard-coded counts.
    """
    with connect() as c:
        rooms = c.execute("SELECT COUNT(*) FROM rooms").fetchone()[0]
        rooms_available = c.execute("SELECT COUNT(*) FROM rooms WHERE available=1").fetchone()[0]
        buildings = c.execute("SELECT COUNT(DISTINCT building) FROM rooms").fetchone()[0]
        staff = c.execute("SELECT COUNT(*) FROM staff").fetchone()[0]
        staff_available = c.execute("SELECT COUNT(*) FROM staff WHERE available=1").fetchone()[0]
        inventory_items = c.execute("SELECT COUNT(*) FROM inventory").fetchone()[0]
        low_stock = c.execute("SELECT COUNT(*) FROM inventory WHERE quantity <= reorder_level").fetchone()[0]
        class_slots = c.execute("SELECT COUNT(*) FROM classes").fetchone()[0]
    return {
        "name": "Horizon Campus",
        "platform": "CampusOps Nexus",
        "tagline": "Intelligent Campus Operations",
        "description": app.description,
        "version": app.version,
        "roles": [{"name": role, "authority": AUTHORITY_BY_ROLE.get(role, "")} for role in ROLE_PERMS],
        "intake_channels": INTAKE_CHANNELS,
        "approval_kinds": list(APPROVAL_PERMISSION.keys()),
        "sla_hours": {u: sla_hours(u) for u in ("Critical", "High", "Medium", "Low")},
        "repair_approval_threshold": config.REPAIR_APPROVAL_THRESHOLD,
        "counts": {
            "rooms": rooms, "rooms_available": rooms_available, "buildings": buildings,
            "staff": staff, "staff_available": staff_available,
            "inventory_items": inventory_items, "low_stock": low_stock, "class_slots": class_slots,
        },
    }


@app.get("/api/meta/sla")
def sla_meta():
    return {"hours_by_urgency": {u: sla_hours(u) for u in ("Critical", "High", "Medium", "Low")},
            "repair_approval_threshold": config.REPAIR_APPROVAL_THRESHOLD,
            "valid_transitions": {k: sorted(v) for k, v in workflows.VALID_TRANSITIONS.items()}}
