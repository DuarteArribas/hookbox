"""Structured logs: one JSON line per event (ADR-0013).

Never log headers, bodies, query strings, paths, IPs or tokens (NFR-9, TM-4).
Callers pass only the fields below; anything else is refused, so a careless
call can't leak captured content.
"""

import json
import sys

ALLOWED_FIELDS = frozenset(
    {
        "binId",
        "requestId",
        "status",
        "sender",
        "bodySize",
        "truncated",
        "latencyMs",
        "retryAfter",
        "evicted",
        "error",
        "awsRequestId",
        "apiId",
        "route",
        "connectionId",
        "pushed",
        "gone",  # API Gateway's ID for a WebSocket: not a secret, sending needs IAM
    }
)


def log(event: str, **fields) -> None:
    unexpected = set(fields) - ALLOWED_FIELDS
    if unexpected:
        raise ValueError(f"log field not allowed: {sorted(unexpected)}")
    line = {"event": event, **{k: v for k, v in fields.items() if v is not None}}
    print(json.dumps(line, default=str), file=sys.stdout, flush=True)
