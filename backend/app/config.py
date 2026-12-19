"""Runtime configuration. All values come from environment variables with safe defaults."""
import os
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]


def _load_dotenv(path: Path) -> None:
    """Load KEY=VALUE pairs from an optional .env file without extra dependencies.
    Existing environment variables always win."""
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key, value = key.strip(), value.strip().strip('"').strip("'")
        if key and key not in os.environ:
            os.environ[key] = value


_load_dotenv(BACKEND_DIR / ".env")

DB_PATH = Path(os.getenv("CAMPUSOPS_DB", str(BACKEND_DIR / "campusops.db")))

# Secret used to sign session tokens. The fallback is for local demo use only.
SECRET = os.getenv("CAMPUSOPS_SECRET", "")
SECRET_IS_EPHEMERAL = not bool(SECRET)
_SECRET = SECRET or "dev-only-insecure-secret-change-me-before-deployment"

TOKEN_TTL_SECONDS = int(os.getenv("CAMPUSOPS_TOKEN_TTL", str(8 * 3600)))

# Login throttling. Failed attempts are counted in the shared store so every worker
# applies the same limits. Set CAMPUSOPS_THROTTLE_BACKEND=memory only for a single
# process (tests or a local demo).
LOGIN_THROTTLE_BACKEND = (os.getenv("CAMPUSOPS_THROTTLE_BACKEND", "database").strip().lower() or "database")
LOGIN_THROTTLE_WINDOW_SECONDS = int(os.getenv("CAMPUSOPS_THROTTLE_WINDOW", "300"))
LOGIN_THROTTLE_MAX_FAILURES = int(os.getenv("CAMPUSOPS_THROTTLE_MAX_FAILURES", "8"))
LOGIN_THROTTLE_MAX_FAILURES_PER_CLIENT = int(os.getenv("CAMPUSOPS_THROTTLE_MAX_CLIENT_FAILURES", "40"))

# Outbound email (Resend). When RESEND_API_KEY is empty, notifications stay in the
# persistent outbox with status "queued" and are clearly marked as not sent.
RESEND_API_KEY = os.getenv("RESEND_API_KEY", "").strip()
EMAIL_FROM = os.getenv("EMAIL_FROM", "Horizon Campus <onboarding@resend.dev>").strip()
RESEND_API_URL = os.getenv("RESEND_API_URL", "https://api.resend.com/emails").strip()

# Outbound webhook. When WEBHOOK_URL is empty, webhook notifications stay queued.
WEBHOOK_URL = os.getenv("WEBHOOK_URL", "").strip()

# Repairs costing at least this amount need a separate approver.
REPAIR_APPROVAL_THRESHOLD = float(os.getenv("REPAIR_APPROVAL_THRESHOLD", "3000"))

# Comma-separated list of allowed browser origins for CORS.
CORS_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "CORS_ORIGINS",
        "http://localhost:5173,http://localhost:5174,http://127.0.0.1:5173,http://127.0.0.1:5174",
    ).split(",")
    if o.strip()
]
