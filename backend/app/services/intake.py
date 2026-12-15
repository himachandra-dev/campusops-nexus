"""Deterministic natural-language intake.

Extraction uses transparent keyword and pattern rules so the demo works without an
external AI key, and so every decision can be explained and tested. Permissions,
stock and scheduling stay in deterministic code; this module only proposes fields.
"""
import re
from datetime import datetime, timedelta, timezone

# Order matters: the first matching category wins.
CATEGORY_RULES = [
    ("Electrical", ["power", "electric", "spark", "circuit", "breaker", "light", "fuse", "short circuit"]),
    ("Network", ["wifi", "wi-fi", "internet", "network", "access point", "connect", "router", "lan"]),
    ("Projector", ["projector", "hdmi", "display", "screen"]),
    ("Plumbing", ["water leak", "leak", "pipe", "tap", "plumbing", "washroom", "drain", "flood"]),
    ("HVAC", ["air condition", "ac not", "aircon", "heating", "ventilation", "fan"]),
    ("Cleaning", ["clean", "garbage", "spill", "sanitation", "trash", "dust"]),
    ("Booking", ["book", "booking", "reserve", "room unavailable"]),
]

CRITICAL_TERMS = ["exam", "fire", "spark", "danger", "unsafe", "critical", "flood", "emergency", "smoke", "injury", "shock"]
HIGH_TERMS = ["urgent", "outage", "down", "cannot", "can't", "not working", "multiple", "immediately", "asap", "many users", "everyone"]
MEDIUM_TERMS = ["soon", "today", "class", "lecture", "tomorrow", "this week"]

ASSET_TERMS = [
    "wifi access point", "access point", "projector", "wifi", "wi-fi", "computer", "circuit breaker",
    "lamp", "light", "water pipe", "pipe", "hdmi", "tap", "router", "air conditioner", "fan",
]

# Location hints for plain building names. Explicit room codes always win.
LOCATION_HINTS = [
    ("library", "LIB-1"),
    ("reading hall", "LIB-1"),
    ("block a", "A-101"),
    ("block b", "B-201"),
    ("block c", "C-301"),
]

CODE_RE = re.compile(r"\b((?:A|B|C)-\d{2,3}|LIB-\d+)\b", re.I)
BLOCK_ROOM_RE = re.compile(r"\b(?:block|building)\s+([a-z])\s*(?:,|\s)*\s*room\s*(\d{2,3})\b", re.I)
PLAIN_ROOM_RE = re.compile(r"\broom\s+(\d{2,3})\b", re.I)


def extract(text: str, room_codes: set[str] | None = None):
    raw = " ".join((text or "").split())
    low = raw.lower()

    category = "General"
    for name, terms in CATEGORY_RULES:
        if any(t in low for t in terms):
            category = name
            break

    urgency = "Low"
    if any(t in low for t in CRITICAL_TERMS):
        urgency = "Critical"
    elif any(t in low for t in HIGH_TERMS):
        urgency = "High"
    elif any(t in low for t in MEDIUM_TERMS):
        urgency = "Medium"

    location = ""
    m = CODE_RE.search(raw)
    if m:
        location = m.group(1).upper()
    else:
        m = BLOCK_ROOM_RE.search(low)
        if m:
            location = f"{m.group(1).upper()}-{m.group(2)}"
        else:
            m = PLAIN_ROOM_RE.search(low)
            if m:
                # "Room 101" has no building letter; resolve it when a building is named.
                for token, place in LOCATION_HINTS:
                    if token.startswith("block") and token in low:
                        location = f"{place.split('-')[0]}-{m.group(1)}"
                        break
    if not location:
        for token, place in LOCATION_HINTS:
            if token in low:
                location = place
                break

    asset = ""
    for term in ASSET_TERMS:
        if term in low:
            asset = term
            break

    missing = []
    if not raw:
        missing.append("a short description of the issue")
    if not location:
        missing.append("location (for example A-101, Library, or Block B Room 201)")
    elif room_codes is not None and location not in room_codes:
        missing.append(f"a valid campus room (got '{location}', which is not in the room register)")

    title = (raw[:72] + "…") if len(raw) > 72 else raw
    summary = (
        f"{category} issue at {location or 'unspecified location'}; urgency {urgency.lower()}. "
        + raw[:180]
    )
    return {
        "title": title or "Unspecified campus issue",
        "category": category,
        "location": location,
        "urgency": urgency,
        "asset": asset,
        "missing": missing,
        "summary": summary,
        "text": raw,
    }


def required_part_for(text: str, category: str) -> str:
    """Map an issue description to the spare part it normally needs (SKU)."""
    low = (text or "").lower()
    if "lamp" in low:
        return "LAMP-3"
    if category == "Network" or any(t in low for t in ["wifi", "wi-fi", "access point", "router", "internet"]):
        return "AP-01"
    if category == "Electrical" or any(t in low for t in ["breaker", "power failure", "spark", "circuit"]):
        return "CB-10"
    if any(t in low for t in ["hdmi", "display cable"]):
        return "HDMI-2"
    if category == "Plumbing" or any(t in low for t in ["pipe", "leak", "tap", "water"]):
        return "PIPE-1"
    return ""


def due_time(urgency: str, now: datetime | None = None) -> str:
    hours = {"Critical": 1, "High": 4, "Medium": 24, "Low": 72}.get(urgency, 24)
    base = now or datetime.now(timezone.utc)
    return (base + timedelta(hours=hours)).isoformat()


def sla_hours(urgency: str) -> int:
    return {"Critical": 1, "High": 4, "Medium": 24, "Low": 72}.get(urgency, 24)
