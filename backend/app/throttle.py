"""Login throttling shared by every backend worker.

Failed sign-in attempts are counted in a SQLite table next to the application
database, so all worker processes on the same host share one set of counters.
Expired rows are deleted during each write, and the table is capped so random
usernames cannot grow it without limit.

If the store cannot be reached (locked file, read-only disk), the request falls
back to an in-process counter and a warning is logged once. Sign-in therefore
keeps working during a storage problem, but the shared limits apply again as
soon as the store recovers.
"""
import logging
import sqlite3
import threading
import time

from . import config

log = logging.getLogger("campusops.throttle")

CLIENT_KEY_SUFFIX = "*"  # cannot collide with a username (usernames allow only A-Za-z0-9_.-)
MAX_TRACKED_ROWS = 20_000
_outage_logged = False

_SCHEMA = """
CREATE TABLE IF NOT EXISTS login_throttle (
    key TEXT NOT NULL,
    attempted_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_login_throttle_key ON login_throttle(key, attempted_at);
"""

_schema_ready = False
_schema_lock = threading.Lock()


class TooManyAttempts(RuntimeError):
    """Raised when the username or the client has too many recent failures."""


class _MemoryStore:
    """Per-process fallback used when the shared store is unavailable."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._rows: dict[str, list[float]] = {}

    def counts(self, keys: list[str], since: float) -> dict[str, int]:
        with self._lock:
            return {key: sum(1 for t in self._rows.get(key, []) if t >= since) for key in keys}

    def add(self, keys: list[str], now: float, since: float) -> None:
        with self._lock:
            for key in keys:
                self._rows.setdefault(key, []).append(now)
            for key in list(self._rows):
                kept = [t for t in self._rows[key] if t >= since]
                if kept:
                    self._rows[key] = kept
                else:
                    self._rows.pop(key, None)
            while len(self._rows) > MAX_TRACKED_ROWS:
                self._rows.pop(next(iter(self._rows)))

    def clear(self, key: str) -> None:
        with self._lock:
            self._rows.pop(key, None)


_MEMORY = _MemoryStore()


def _limits() -> tuple[int, int, int]:
    window = max(1, int(config.LOGIN_THROTTLE_WINDOW_SECONDS))
    per_user = max(1, int(config.LOGIN_THROTTLE_MAX_FAILURES))
    per_client = max(1, int(config.LOGIN_THROTTLE_MAX_FAILURES_PER_CLIENT))
    return window, per_user, per_client


def _use_shared_store() -> bool:
    return config.LOGIN_THROTTLE_BACKEND != "memory"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(config.DB_PATH, timeout=15)
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn


def _ensure_schema() -> None:
    global _schema_ready
    if _schema_ready:
        return
    with _schema_lock:
        if _schema_ready:
            return
        with _connect() as c:
            c.executescript(_SCHEMA)
        _schema_ready = True


def _prune(c: sqlite3.Connection, since: float) -> None:
    c.execute("DELETE FROM login_throttle WHERE attempted_at < ?", (since,))
    total = c.execute("SELECT COUNT(*) FROM login_throttle").fetchone()[0]
    if total > MAX_TRACKED_ROWS:
        c.execute(
            "DELETE FROM login_throttle WHERE rowid IN "
            "(SELECT rowid FROM login_throttle ORDER BY attempted_at ASC LIMIT ?)",
            (total - MAX_TRACKED_ROWS,),
        )


def _db_counts(keys: list[str], since: float) -> dict[str, int]:
    _ensure_schema()
    placeholders = ",".join("?" for _ in keys)
    with _connect() as c:
        rows = c.execute(
            f"SELECT key, COUNT(*) FROM login_throttle "  # noqa: S608 - placeholders, not values
            f"WHERE key IN ({placeholders}) AND attempted_at >= ? GROUP BY key",
            (*keys, since),
        ).fetchall()
    return {row[0]: int(row[1]) for row in rows}


def _warn_outage(exc: Exception) -> None:
    global _outage_logged
    if not _outage_logged:
        _outage_logged = True
        log.warning(
            "Login throttle store is unavailable (%s). Falling back to in-process counters until it recovers.",
            exc,
        )


def _keys(key: str, client_key: str | None) -> list[str]:
    return [key] + ([client_key] if client_key else [])


def check(key: str, client_key: str | None = None) -> None:
    """Raise TooManyAttempts when either limit is reached for the window."""
    window, per_user, per_client = _limits()
    keys = _keys(key, client_key)
    since = time.time() - window
    counts: dict[str, int]
    if _use_shared_store():
        try:
            counts = _db_counts(keys, since)
        except (sqlite3.Error, OSError) as exc:
            _warn_outage(exc)
            counts = _MEMORY.counts(keys, since)
    else:
        counts = _MEMORY.counts(keys, since)
    if counts.get(key, 0) >= per_user:
        raise TooManyAttempts("too_many_attempts")
    if client_key and counts.get(client_key, 0) >= per_client:
        raise TooManyAttempts("too_many_attempts")


def record_failure(key: str, client_key: str | None = None) -> None:
    """Record one failed sign-in for the username and, optionally, the client."""
    window, _, _ = _limits()
    now = time.time()
    since = now - window
    keys = _keys(key, client_key)
    if _use_shared_store():
        try:
            _ensure_schema()
            with _connect() as c:
                c.execute("BEGIN IMMEDIATE")
                c.executemany(
                    "INSERT INTO login_throttle(key, attempted_at) VALUES(?,?)",
                    [(k, now) for k in keys],
                )
                _prune(c, since)
            return
        except (sqlite3.Error, OSError) as exc:
            _warn_outage(exc)
    _MEMORY.add(keys, now, since)


def clear(key: str) -> None:
    """Forget the failures for one username after a successful sign-in."""
    if _use_shared_store():
        try:
            _ensure_schema()
            with _connect() as c:
                c.execute("DELETE FROM login_throttle WHERE key=?", (key,))
        except (sqlite3.Error, OSError) as exc:
            _warn_outage(exc)
    _MEMORY.clear(key)


def reset_store() -> None:
    """Clear all counters. Used by tests and by operators during an incident."""
    global _outage_logged, _schema_ready
    _schema_ready = False
    if _use_shared_store():
        try:
            _ensure_schema()
            with _connect() as c:
                c.execute("DELETE FROM login_throttle")
        except (sqlite3.Error, OSError) as exc:
            _warn_outage(exc)
    with _MEMORY._lock:  # noqa: SLF001 - same module owns the store
        _MEMORY._rows.clear()
    _outage_logged = False


def count_rows() -> int:
    """Number of stored failure rows. Used by tests and health diagnostics."""
    if not _use_shared_store():
        with _MEMORY._lock:
            return sum(len(v) for v in _MEMORY._rows.values())
    _ensure_schema()
    with _connect() as c:
        return int(c.execute("SELECT COUNT(*) FROM login_throttle").fetchone()[0])
