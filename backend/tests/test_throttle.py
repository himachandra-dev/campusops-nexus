"""Shared login throttle: limits, expiry, concurrency, outages and enumeration.

The throttle stores failures in the `login_throttle` table next to the application
database, so separate worker processes share one set of counters. These tests use
the isolated test database created by conftest.
"""
import os
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from conftest import TMP_DB
from app import config, throttle

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _rows():
    conn = sqlite3.connect(TMP_DB)
    try:
        return conn.execute("SELECT key, attempted_at FROM login_throttle ORDER BY attempted_at").fetchall()
    finally:
        conn.close()


def _age_rows(seconds: int) -> None:
    conn = sqlite3.connect(TMP_DB)
    try:
        conn.execute("UPDATE login_throttle SET attempted_at = attempted_at - ?", (seconds,))
        conn.commit()
    finally:
        conn.close()


def _wrong(client, username):
    return client.post("/api/auth/login", json={"username": username, "password": "wrong-password"})


def test_failures_are_stored_in_the_shared_database(client):
    assert config.LOGIN_THROTTLE_BACKEND == "database"
    assert _wrong(client, "student").status_code == 401
    rows = _rows()
    # One row for the username bucket and one for the per-client bucket.
    assert {r[0].split("|")[1] for r in rows} == {"student", "*"}
    assert len(rows) == 2


def test_username_limit_blocks_even_with_the_correct_password(client):
    for _ in range(config.LOGIN_THROTTLE_MAX_FAILURES):
        assert _wrong(client, "student").status_code == 401
    blocked = client.post("/api/auth/login", json={"username": "student", "password": "student123"})
    assert blocked.status_code == 429
    assert "Too many failed sign-in attempts" in blocked.json()["detail"]


def test_client_limit_stops_password_spraying_across_usernames(client):
    for i in range(config.LOGIN_THROTTLE_MAX_FAILURES_PER_CLIENT):
        assert _wrong(client, f"spray-{i}").status_code == 401
    # A fresh username is still blocked: the client bucket is full.
    assert _wrong(client, "spray-final").status_code == 429
    # The correctly limited key is not stored as a username bucket.
    assert all(key.split("|")[1] != "spray-final" for key, _ in _rows())


def test_expired_failures_are_ignored_and_pruned(client, monkeypatch):
    monkeypatch.setattr(config, "LOGIN_THROTTLE_WINDOW_SECONDS", 60)
    for _ in range(config.LOGIN_THROTTLE_MAX_FAILURES):
        assert _wrong(client, "student").status_code == 401
    _age_rows(120)
    # Old failures no longer count, so a correct sign-in succeeds.
    ok = client.post("/api/auth/login", json={"username": "student", "password": "student123"})
    assert ok.status_code == 200
    # Recording a new failure deletes the expired rows.
    assert _wrong(client, "someone-else").status_code == 401
    remaining = _rows()
    assert len(remaining) == 2
    assert {r[0].split("|")[1] for r in remaining} == {"someone-else", "*"}


def test_successful_sign_in_clears_the_username_bucket(client):
    for _ in range(config.LOGIN_THROTTLE_MAX_FAILURES - 1):
        assert _wrong(client, "manager").status_code == 401
    ok = client.post("/api/auth/login", json={"username": "manager", "password": "manager123"})
    assert ok.status_code == 200
    keys = [key.split("|")[1] for key, _ in _rows()]
    assert "manager" not in keys
    # The client bucket keeps its history so spraying stays limited.
    assert "*" in keys


def test_concurrent_failures_are_recorded_without_errors(client):
    def fail(_: int) -> None:
        throttle.record_failure("concurrent-user|race", "concurrent-client|*")

    with ThreadPoolExecutor(max_workers=12) as pool:
        list(pool.map(fail, range(24)))

    rows = _rows()
    assert len(rows) == 48
    with pytest.raises(throttle.TooManyAttempts):
        throttle.check("concurrent-user|race", "concurrent-client|*")


def test_another_process_shares_the_same_counters(client):
    """A second worker process must see and block on failures made by the first."""
    script = (
        "from app import throttle\n"
        "for _ in range(8):\n"
        "    throttle.record_failure('testclient|student', 'testclient|*')\n"
    )
    env = dict(os.environ)
    env["PYTHONPATH"] = str(BACKEND_DIR)
    env["CAMPUSOPS_DB"] = str(TMP_DB)
    result = subprocess.run([sys.executable, "-c", script], cwd=str(BACKEND_DIR), env=env, capture_output=True, text=True, timeout=90)
    assert result.returncode == 0, result.stderr

    rows = _rows()
    assert len(rows) == 16  # 8 username rows + 8 client rows written by the other process
    assert client.post("/api/auth/login", json={"username": "student", "password": "student123"}).status_code == 429


def test_storage_outage_falls_back_to_memory_instead_of_failing(client, monkeypatch):
    def broken_connect():
        raise sqlite3.OperationalError("database is locked")

    monkeypatch.setattr(throttle, "_connect", broken_connect)
    throttle.reset_store()  # also resets the cached schema flag
    for _ in range(config.LOGIN_THROTTLE_MAX_FAILURES):
        assert _wrong(client, "student").status_code == 401
    # The in-process fallback still blocks; the API never returns 500.
    assert client.post("/api/auth/login", json={"username": "student", "password": "student123"}).status_code == 429


def test_unknown_and_known_accounts_look_identical(client):
    for _ in range(config.LOGIN_THROTTLE_MAX_FAILURES):
        unknown = _wrong(client, "ghost-account")
    known_blocked = client.post("/api/auth/login", json={"username": "ghost-account", "password": "student123"})
    assert unknown.status_code == 401 and known_blocked.status_code == 429
    assert known_blocked.json()["detail"] == "Too many failed sign-in attempts. Try again in a few minutes."

    # After clearing the client limit, a wrong password and an unknown user differ only by nothing.
    throttle.reset_store()
    wrong_password = client.post("/api/auth/login", json={"username": "student", "password": "nope"})
    unknown_user = client.post("/api/auth/login", json={"username": "no-such-person", "password": "nope"})
    assert wrong_password.status_code == unknown_user.status_code == 401
    assert wrong_password.json() == unknown_user.json()


def test_throttle_table_is_capped(monkeypatch):
    monkeypatch.setattr(throttle, "MAX_TRACKED_ROWS", 50)
    throttle.reset_store()
    for i in range(80):
        throttle.record_failure(f"bulk-{i}|cap", "bulk-client|*")
    assert throttle.count_rows() <= 50
