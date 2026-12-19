"""Pytest fixtures: every test gets a fresh seeded SQLite database."""
import os
import sys
import tempfile
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

TMP_DB = Path(tempfile.mkdtemp(prefix="campusops-tests-")) / "test.db"
os.environ["CAMPUSOPS_DB"] = str(TMP_DB)
os.environ["CAMPUSOPS_SECRET"] = "test-secret-for-unit-tests-only"
os.environ.pop("RESEND_API_KEY", None)
os.environ.pop("WEBHOOK_URL", None)

from fastapi.testclient import TestClient  # noqa: E402
from app.main import app  # noqa: E402
from app.database import init_db  # noqa: E402
from app import throttle  # noqa: E402

CREDENTIALS = {
    "student": "student123",
    "tech": "tech123",
    "manager": "manager123",
    "facilities": "facilities123",
    "procurement": "procurement123",
    "admin": "admin123",
}


@pytest.fixture()
def client():
    for suffix in ("", "-wal", "-shm", "-journal"):
        p = Path(str(TMP_DB) + suffix)
        if p.exists():
            p.unlink()
    init_db()
    throttle.reset_store()  # fresh shared counters for every test
    with TestClient(app) as test_client:
        yield test_client


def login(client, username, password=None):
    r = client.post("/api/auth/login", json={"username": username, "password": password or CREDENTIALS[username]})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


@pytest.fixture()
def student(client):
    return login(client, "student")


@pytest.fixture()
def tech(client):
    return login(client, "tech")


@pytest.fixture()
def manager(client):
    return login(client, "manager")


@pytest.fixture()
def facilities(client):
    return login(client, "facilities")


@pytest.fixture()
def procurement(client):
    return login(client, "procurement")


@pytest.fixture()
def admin(client):
    return login(client, "admin")
