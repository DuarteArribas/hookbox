"""Sender detection and default titles (FR-15), and delivery IDs (FR-34)."""

import json
from dataclasses import dataclass

from hookbox import config


@dataclass(frozen=True)
class Detected:
    sender: str | None
    title: str
    delivery_id: str | None  # the same on every retry of one delivery


def detect(method: str, path: str, headers: dict, body: bytes, truncated: bool) -> Detected:
    """Headers arrive lowercase (format 2.0), so lookups use lowercase names."""
    if "x-github-event" in headers:
        return Detected(
            "github",
            _title(f"GitHub · {headers['x-github-event']}"),
            headers.get("x-github-delivery") or None,
        )
    if "stripe-signature" in headers:
        event = _json_object(body) if not truncated else None
        event_type = event.get("type") if event else None
        event_id = event.get("id") if event else None
        return Detected(
            "stripe",
            _title(f"Stripe · {event_type}" if isinstance(event_type, str) else "Stripe"),
            event_id if isinstance(event_id, str) else None,
        )
    if "x-slack-signature" in headers:
        return Detected("slack", "Slack", None)
    if headers.get("user-agent", "").startswith("curl/"):
        return Detected("curl", "curl", None)
    return Detected(None, _title(f"{method} {path}"), None)


def _title(text: str) -> str:
    return text[: config.MAX_TITLE_CHARS]


def _json_object(body: bytes) -> dict | None:
    try:
        value = json.loads(body)
    except ValueError:
        return None
    return value if isinstance(value, dict) else None
