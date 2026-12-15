"""Password hashing, signed bearer tokens, token revocation and login throttling."""
import base64
import hashlib
import hmac
import json
import os
import time
import uuid

from . import config

PBKDF2_ITERATIONS = 240_000
_HASH_PREFIX = "pbkdf2_sha256$"

# Simple in-process brute-force guard for the demo. A production deployment should
# keep this in a shared store (for example Redis) in front of multiple workers.
_FAILED_LOGINS: dict[str, list[float]] = {}
MAX_FAILURES = 8
FAILURE_WINDOW_SECONDS = 300


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or base64.urlsafe_b64encode(os.urandom(16)).decode().rstrip("=")
    digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), PBKDF2_ITERATIONS).hex()
    return f"{_HASH_PREFIX}{salt}${digest}"


def is_hashed(stored: str) -> bool:
    return stored.startswith(_HASH_PREFIX)


def verify_password(stored: str, password: str) -> bool:
    if stored.startswith(_HASH_PREFIX):
        try:
            _, salt, digest = stored.split("$", 2)
        except ValueError:
            return False
        check = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), PBKDF2_ITERATIONS).hex()
        return hmac.compare_digest(check, digest)
    # Legacy plaintext row from an old database file. Callers upgrade it after a
    # successful login (see upgrade_password_if_needed).
    return hmac.compare_digest(stored, password)


def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def issue_token(username: str, token_version: int) -> str:
    claims = {
        "sub": username,
        "tv": token_version,
        "exp": int(time.time()) + config.TOKEN_TTL_SECONDS,
        "jti": uuid.uuid4().hex,
        "iat": int(time.time()),
    }
    payload = _b64(json.dumps(claims, separators=(",", ":")).encode())
    signature = _b64(hmac.new(config._SECRET.encode(), payload.encode(), hashlib.sha256).digest())
    return f"{payload}.{signature}"


def decode_token(token: str) -> dict:
    """Verify signature and expiry. Raises ValueError on any problem."""
    try:
        payload, supplied = token.split(".", 1)
    except ValueError:
        raise ValueError("malformed")
    expected = _b64(hmac.new(config._SECRET.encode(), payload.encode(), hashlib.sha256).digest())
    if not hmac.compare_digest(supplied, expected):
        raise ValueError("signature")
    claims = json.loads(_unb64(payload))
    if int(claims.get("exp", 0)) < int(time.time()):
        raise ValueError("expired")
    if not claims.get("sub") or not claims.get("jti"):
        raise ValueError("claims")
    return claims


def login_throttle_key(username: str, client: str) -> str:
    return f"{client}|{username.strip().lower()}"


def check_login_throttle(key: str) -> None:
    now = time.time()
    attempts = [t for t in _FAILED_LOGINS.get(key, []) if now - t < FAILURE_WINDOW_SECONDS]
    _FAILED_LOGINS[key] = attempts
    if len(attempts) >= MAX_FAILURES:
        raise RuntimeError("too_many_attempts")


def record_login_failure(key: str) -> None:
    _FAILED_LOGINS.setdefault(key, []).append(time.time())


def clear_login_failures(key: str) -> None:
    _FAILED_LOGINS.pop(key, None)
