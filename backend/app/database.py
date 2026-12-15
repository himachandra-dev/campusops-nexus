"""SQLite persistence layer: schema, additive migrations for old database files, and seed data."""
import sqlite3
from datetime import datetime, timedelta, timezone

from . import config
from .security import hash_password, is_hashed

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    email TEXT,
    token_version INTEGER NOT NULL DEFAULT 0,
    created_at TEXT
);
CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti TEXT PRIMARY KEY,
    expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    building TEXT NOT NULL,
    floor INTEGER NOT NULL DEFAULT 1,
    capacity INTEGER NOT NULL,
    equipment TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'Classroom',
    available INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS staff (
    id INTEGER PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    username TEXT,
    skills TEXT NOT NULL,
    shift_start INTEGER NOT NULL,
    shift_end INTEGER NOT NULL,
    available INTEGER NOT NULL DEFAULT 1,
    max_jobs INTEGER NOT NULL DEFAULT 4
);
CREATE TABLE IF NOT EXISTS inventory (
    id INTEGER PRIMARY KEY,
    sku TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    reorder_level INTEGER NOT NULL,
    unit_cost REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    location TEXT NOT NULL,
    urgency TEXT NOT NULL,
    asset TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Open',
    reporter TEXT NOT NULL,
    assigned_to INTEGER,
    created_at TEXT NOT NULL,
    sla_due TEXT NOT NULL,
    summary TEXT NOT NULL,
    correlation_group TEXT NOT NULL,
    required_part TEXT NOT NULL DEFAULT '',
    part_reserved INTEGER NOT NULL DEFAULT 0,
    blocked_reason TEXT NOT NULL DEFAULT '',
    event_key TEXT UNIQUE,
    source TEXT NOT NULL DEFAULT 'form',
    resolved_at TEXT,
    escalated INTEGER NOT NULL DEFAULT 0,
    repair_cost REAL NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_code TEXT NOT NULL,
    title TEXT NOT NULL,
    requester TEXT NOT NULL,
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Confirmed',
    created_at TEXT,
    event_key TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS classes (
    id INTEGER PRIMARY KEY,
    room_code TEXT NOT NULL,
    course_code TEXT NOT NULL,
    course_name TEXT NOT NULL,
    faculty TEXT NOT NULL,
    day_of_week INTEGER NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    session_type TEXT NOT NULL DEFAULT 'class'
);
CREATE TABLE IF NOT EXISTS approvals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    incident_id INTEGER,
    kind TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'Pending',
    decided_by TEXT,
    created_at TEXT NOT NULL,
    decided_at TEXT,
    note TEXT NOT NULL DEFAULT '',
    payload TEXT NOT NULL DEFAULT '{}',
    executed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    channel TEXT NOT NULL,
    recipient TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    created_at TEXT NOT NULL,
    event_key TEXT UNIQUE,
    status TEXT NOT NULL DEFAULT 'queued',
    provider_id TEXT,
    error TEXT,
    sent_at TEXT
);
CREATE TABLE IF NOT EXISTS event_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_key TEXT UNIQUE NOT NULL,
    event_type TEXT NOT NULL,
    payload TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS email_inbox (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_key TEXT UNIQUE,
    sender TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    received_at TEXT NOT NULL,
    processed INTEGER NOT NULL DEFAULT 0,
    incident_id INTEGER,
    status TEXT NOT NULL DEFAULT 'received',
    message TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS chat_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    draft TEXT NOT NULL DEFAULT '',
    incident_id INTEGER,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS chat_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS maintenance_history (
    id INTEGER PRIMARY KEY,
    room_code TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    action TEXT NOT NULL,
    cost REAL NOT NULL DEFAULT 0,
    resolved_at TEXT NOT NULL,
    incident_id INTEGER
);
"""

# Columns added over time. Old database files get them through ALTER TABLE.
MIGRATIONS = [
    ("users", "email", "TEXT"),
    ("users", "token_version", "INTEGER NOT NULL DEFAULT 0"),
    ("users", "created_at", "TEXT"),
    ("rooms", "floor", "INTEGER NOT NULL DEFAULT 1"),
    ("rooms", "kind", "TEXT NOT NULL DEFAULT 'Classroom'"),
    ("staff", "username", "TEXT"),
    ("staff", "max_jobs", "INTEGER NOT NULL DEFAULT 4"),
    ("inventory", "unit_cost", "REAL NOT NULL DEFAULT 0"),
    ("incidents", "source", "TEXT NOT NULL DEFAULT 'form'"),
    ("incidents", "resolved_at", "TEXT"),
    ("incidents", "escalated", "INTEGER NOT NULL DEFAULT 0"),
    ("incidents", "repair_cost", "REAL NOT NULL DEFAULT 0"),
    ("bookings", "created_at", "TEXT"),
    ("bookings", "event_key", "TEXT"),
    ("approvals", "decided_at", "TEXT"),
    ("approvals", "note", "TEXT NOT NULL DEFAULT ''"),
    ("approvals", "payload", "TEXT NOT NULL DEFAULT '{}'"),
    ("approvals", "executed", "INTEGER NOT NULL DEFAULT 0"),
    ("notifications", "status", "TEXT NOT NULL DEFAULT 'queued'"),
    ("notifications", "provider_id", "TEXT"),
    ("notifications", "error", "TEXT"),
    ("notifications", "sent_at", "TEXT"),
]

SEED_USERS = [
    ("student", "student123", "Student / Faculty", "Ananya Student", None),
    ("tech", "tech123", "Technician", "Ravi Kumar", None),
    ("manager", "manager123", "Department Manager", "Meera Manager", None),
    ("facilities", "facilities123", "Facilities Administrator", "Karthik Facilities", None),
    ("procurement", "procurement123", "Procurement Approver", "Divya Procurement", None),
    ("admin", "admin123", "System Administrator", "System Admin", None),
]

SEED_ROOMS = [
    ("A-101", "Block A", 1, 90, "projector,computer,exam seating", "Exam Hall", 0),
    ("A-102", "Block A", 1, 60, "projector,computer", "Classroom", 1),
    ("A-103", "Block A", 1, 50, "projector,whiteboard", "Classroom", 1),
    ("B-201", "Block B", 2, 80, "projector,computer,lab benches", "Laboratory", 1),
    ("B-202", "Block B", 2, 70, "projector,computers,network rack", "Laboratory", 1),
    ("C-301", "Block C", 3, 45, "projector,computer", "Classroom", 1),
    ("C-302", "Block C", 3, 40, "whiteboard,computer", "Seminar Room", 1),
    ("LIB-1", "Library", 1, 120, "wifi,computers,study desks", "Reading Hall", 1),
]

SEED_STAFF = [
    ("Ravi Kumar", "tech", "electrical,projector,hardware", 8, 18, 1, 4),
    ("Nisha Iyer", None, "network,wifi,hardware", 9, 17, 1, 4),
    ("Arun Das", None, "plumbing,electrical", 8, 16, 1, 3),
    ("Fatima Khan", None, "projector,computer,network", 10, 19, 1, 4),
    ("Suresh Babu", None, "cleaning,plumbing,hardware", 7, 15, 1, 4),
]

SEED_INVENTORY = [
    ("AP-01", "Wi-Fi access point", 0, 2, 6500),
    ("CB-10", "Circuit breaker", 4, 2, 1800),
    ("HDMI-2", "HDMI cable", 8, 3, 450),
    ("LAMP-3", "Projector lamp", 1, 2, 8500),
    ("PIPE-1", "PVC pipe repair kit", 6, 2, 700),
]

# (room, course_code, course_name, faculty, day_of_week Mon=0, start, end, type)
SEED_CLASSES = [
    ("A-101", "CS201", "Data Structures", "Dr. Priya Rao", 0, "10:00", "11:00", "class"),
    ("A-101", "CS201", "Data Structures", "Dr. Priya Rao", 2, "10:00", "11:00", "class"),
    ("A-101", "CS201", "Mid-term Exam", "Dr. Priya Rao", 4, "09:00", "11:00", "exam"),
    ("A-102", "CS102", "Programming Fundamentals", "Prof. Arjun Mehta", 1, "10:00", "11:00", "class"),
    ("A-102", "CS102", "Programming Fundamentals", "Prof. Arjun Mehta", 3, "10:00", "11:00", "class"),
    ("A-103", "MA101", "Discrete Mathematics", "Dr. Leela Nair", 0, "14:00", "15:00", "class"),
    ("B-201", "EC202", "Electronics Lab", "Prof. Vikram Sethi", 1, "14:00", "16:00", "class"),
    ("B-202", "CS305", "Networks Lab", "Dr. Priya Rao", 2, "14:00", "16:00", "class"),
    ("C-301", "HS101", "Technical Communication", "Ms. Kavya Pillai", 3, "11:00", "12:00", "class"),
    ("C-302", "MG201", "Engineering Management", "Dr. Rohan Iyer", 4, "15:00", "16:00", "class"),
    ("LIB-1", "LIB001", "Reading Hour", "Library Desk", 0, "16:00", "17:00", "class"),
]

# Past maintenance records used for recurring-incident analysis.
SEED_HISTORY = [
    (1, "A-101", "Electrical", "Frequent circuit trips during morning classes.", "Replaced faulty circuit breaker (CB-10).", 1800, 62),
    (2, "A-101", "Electrical", "Projector power cut mid-lecture.", "Tightened distribution board connection.", 900, 35),
    (3, "B-201", "Projector", "Projector lamp dim in electronics lab.", "Swapped projector lamp (LAMP-3).", 8500, 48),
    (4, "LIB-1", "Network", "Slow Wi-Fi near reading hall entrance.", "Restarted access point; firmware updated.", 0, 21),
    (5, "A-102", "Plumbing", "Water tap dripping in corridor.", "Replaced washer.", 250, 14),
]


def connect():
    conn = sqlite3.connect(config.DB_PATH, timeout=20)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def _columns(c, table):
    return {row[1] for row in c.execute(f"PRAGMA table_info({table})")}


def _ensure_column(c, table, column, ddl):
    if column not in _columns(c, table):
        c.execute(f"ALTER TABLE {table} ADD COLUMN {column} {ddl}")


def _migrate(c):
    for table, column, ddl in MIGRATIONS:
        _ensure_column(c, table, column, ddl)
    # Older database files seeded staff without a unique key, which duplicated rows
    # on every startup. Keep the oldest row per name, then enforce uniqueness.
    c.execute("DELETE FROM staff WHERE id NOT IN (SELECT MIN(id) FROM staff GROUP BY name)")
    c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_name ON staff(name)")
    c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_username ON staff(username) WHERE username IS NOT NULL")
    c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_classes_slot ON classes(room_code, course_code, day_of_week, start_time)")
    # Upgrade any legacy plaintext demo password to PBKDF2 in place.
    for row in c.execute("SELECT id, password FROM users").fetchall():
        if not is_hashed(row["password"]):
            c.execute("UPDATE users SET password=? WHERE id=?", (hash_password(row["password"]), row["id"]))
    # Backfill timestamps added later so date based analytics does not fail.
    now = datetime.now(timezone.utc).isoformat()
    c.execute("UPDATE users SET created_at=? WHERE created_at IS NULL", (now,))
    c.execute("UPDATE bookings SET created_at=? WHERE created_at IS NULL", (now,))


def _seed(c):
    now = datetime.now(timezone.utc)
    now_iso = now.isoformat()

    for username, password, role, name, email in SEED_USERS:
        existing = c.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone()
        if not existing:
            c.execute(
                "INSERT INTO users(username,password,role,name,email,created_at) VALUES(?,?,?,?,?,?)",
                (username, hash_password(password), role, name, email, now_iso),
            )
        else:
            c.execute("UPDATE users SET role=?, name=? WHERE username=?", (role, name, username))

    for code, building, floor, capacity, equipment, kind, available in SEED_ROOMS:
        c.execute(
            "INSERT OR IGNORE INTO rooms(code,building,floor,capacity,equipment,kind,available) VALUES(?,?,?,?,?,?,?)",
            (code, building, floor, capacity, equipment, kind, available),
        )

    for name, username, skills, start, end, available, max_jobs in SEED_STAFF:
        c.execute(
            "INSERT OR IGNORE INTO staff(name,username,skills,shift_start,shift_end,available,max_jobs) VALUES(?,?,?,?,?,?,?)",
            (name, username, skills, start, end, available, max_jobs),
        )
        if username:
            c.execute("UPDATE staff SET username=? WHERE name=? AND username IS NULL", (username, name))

    for sku, name, qty, reorder, cost in SEED_INVENTORY:
        c.execute(
            "INSERT OR IGNORE INTO inventory(sku,name,quantity,reorder_level,unit_cost) VALUES(?,?,?,?,?)",
            (sku, name, qty, reorder, cost),
        )

    for room, code, cname, faculty, day, start, end, kind in SEED_CLASSES:
        c.execute(
            "INSERT OR IGNORE INTO classes(room_code,course_code,course_name,faculty,day_of_week,start_time,end_time,session_type) VALUES(?,?,?,?,?,?,?,?)",
            (room, code, cname, faculty, day, start, end, kind),
        )

    for hid, room, category, desc, action, cost, days_ago in SEED_HISTORY:
        c.execute(
            "INSERT OR IGNORE INTO maintenance_history(id,room_code,category,description,action,cost,resolved_at) VALUES(?,?,?,?,?,?,?)",
            (hid, room, category, desc, action, cost, (now - timedelta(days=days_ago)).isoformat()),
        )

    # Two disruption scenarios: an exam-hall electrical fault (room out of service) and
    # a library Wi-Fi outage with a zero-stock access point that needs approval.
    exam_due = (now + timedelta(hours=1)).isoformat()
    wifi_due = (now + timedelta(hours=4)).isoformat()
    c.execute(
        """INSERT OR IGNORE INTO incidents
        (id,title,description,category,location,urgency,asset,status,reporter,assigned_to,created_at,sla_due,
         summary,correlation_group,required_part,part_reserved,blocked_reason,event_key,source)
        VALUES(1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            "Exam room electrical fault",
            "Power failure reported before an exam. Circuit breaker CB-10 keeps tripping.",
            "Electrical", "A-101", "Critical", "projector, power", "In Progress", "facilities", 1,
            now_iso, exam_due,
            "Electrical issue at A-101; urgency critical. Power failure reported before an exam.",
            "a-101-electrical", "CB-10", 0, "", "seed-exam-outage", "form",
        ),
    )
    c.execute(
        """INSERT OR IGNORE INTO incidents
        (id,title,description,category,location,urgency,asset,status,reporter,assigned_to,created_at,sla_due,
         summary,correlation_group,required_part,part_reserved,blocked_reason,event_key,source)
        VALUES(2,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
        (
            "Library Wi-Fi outage",
            "Multiple users cannot connect to Wi-Fi in the library. Access point needs replacement.",
            "Network", "LIB-1", "High", "wifi access point", "Blocked", "student", 2,
            now_iso, wifi_due,
            "Network issue at LIB-1; urgency high. Multiple users cannot connect to Wi-Fi in the library.",
            "library-wifi-cluster", "AP-01", 0,
            "Wi-Fi access point (AP-01) out of stock; procurement approval required.",
            "seed-wifi-shortage", "form",
        ),
    )
    c.execute(
        """INSERT OR IGNORE INTO approvals
        (id,incident_id,kind,requested_by,amount,reason,status,created_at,payload)
        VALUES(1,2,'Purchase','facilities',6500,'Wi-Fi access point (AP-01) out of stock; procurement approval required.','Pending',?,?)""",
        (now_iso, '{"sku": "AP-01", "quantity": 1}'),
    )
    c.execute(
        "INSERT OR IGNORE INTO bookings(room_code,title,requester,start_at,end_at,status,created_at,event_key) VALUES(?,?,?,?,?,?,?,?)",
        (
            "A-102", "Department review", "manager",
            (now + timedelta(days=1)).replace(hour=10, minute=0, second=0, microsecond=0).isoformat(),
            (now + timedelta(days=1)).replace(hour=11, minute=0, second=0, microsecond=0).isoformat(),
            "Confirmed", now_iso, "seed-booking-review",
        ),
    )


def init_db():
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as c:
        c.executescript(SCHEMA)
        _migrate(c)
        _seed(c)
