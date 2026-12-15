"""Notification outbox with optional real delivery.

Every notification is first written to SQLite with status "queued". Delivery is
then attempted only when the matching provider is configured:
  * channel "email"  -> Resend API when RESEND_API_KEY is set
  * channel "webhook" -> WEBHOOK_URL when set
Status becomes "sent" only after the provider confirms success, otherwise "failed"
with the error stored. Without credentials the row stays "queued" (simulated outbox).
"""
import json
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone

from .. import config
from ..database import connect


def _post_json(url: str, payload: dict, headers: dict | None = None, timeout: int = 8):
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, response.read().decode("utf-8", "replace")[:1000]


def _resolve_email(recipient: str) -> str:
    if "@" in recipient:
        return recipient
    with connect() as c:
        row = c.execute("SELECT email FROM users WHERE username=?", (recipient,)).fetchone()
    return (row["email"] or "") if row else ""


def provider_status() -> dict:
    return {
        "email": "resend" if config.RESEND_API_KEY else "outbox-only",
        "webhook": "configured" if config.WEBHOOK_URL else "outbox-only",
    }


def notify(channel: str, recipient: str, subject: str, body: str, event_key: str | None = None) -> dict:
    key = event_key or uuid.uuid4().hex
    now = datetime.now(timezone.utc).isoformat()
    with connect() as c:
        cur = c.execute(
            "INSERT OR IGNORE INTO notifications(channel,recipient,subject,body,created_at,event_key,status) VALUES(?,?,?,?,?,?,?)",
            (channel, recipient, subject, body, now, key, "queued"),
        )
        if cur.rowcount == 0:
            return dict(c.execute("SELECT * FROM notifications WHERE event_key=?", (key,)).fetchone())
        nid = cur.lastrowid

    status, provider_id, error = "queued", None, None

    if channel in ("email", "simulated-email"):
        to = _resolve_email(recipient)
        if config.RESEND_API_KEY and to:
            try:
                code, response = _post_json(
                    config.RESEND_API_URL,
                    {"from": config.EMAIL_FROM, "to": [to], "subject": subject, "text": body},
                    {"Authorization": f"Bearer {config.RESEND_API_KEY}"},
                )
                if code in (200, 201):
                    status = "sent"
                    try:
                        provider_id = str(json.loads(response).get("id") or "")
                    except (ValueError, AttributeError):
                        provider_id = ""
                else:
                    status, error = "failed", f"Email provider returned HTTP {code}"
            except urllib.error.HTTPError as exc:
                status, error = "failed", f"Email provider rejected the request (HTTP {exc.code})"
            except Exception as exc:  # network error, timeout, DNS
                status, error = "failed", f"Email delivery error: {exc}"[:300]
        elif config.RESEND_API_KEY and not to:
            error = "No email address on file for this recipient; left queued in outbox."

    elif channel == "webhook":
        if config.WEBHOOK_URL:
            try:
                code, response = _post_json(
                    config.WEBHOOK_URL,
                    {"event_key": key, "recipient": recipient, "subject": subject, "body": body, "sent_at": now},
                )
                if 200 <= code < 300:
                    status, provider_id = "sent", f"HTTP {code}"
                else:
                    status, error = "failed", f"Webhook returned HTTP {code}"
            except Exception as exc:
                status, error = "failed", f"Webhook delivery error: {exc}"[:300]

    with connect() as c:
        c.execute(
            "UPDATE notifications SET status=?, provider_id=?, error=?, sent_at=? WHERE id=?",
            (status, provider_id, error, datetime.now(timezone.utc).isoformat() if status == "sent" else None, nid),
        )
        return dict(c.execute("SELECT * FROM notifications WHERE id=?", (nid,)).fetchone())
