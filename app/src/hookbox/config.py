"""Limits and settings, from docs/02-requirements.md#limits."""

import os

MAX_BODY_BYTES = 256 * 1024  # Maximum body size (FR-7)

# Per-bin capture counters: (window code, window seconds, maximum).
# Two windows approximate "10 per second, bursts of 50" (04 rate limits).
CAPTURE_LIMITS = (
    ("S", 1, 50),
    ("M", 60, 600),
    ("D", 86_400, 1_000),
)

# AWS SDK calls give up quickly so capture can still answer 503 (04 timeouts).
SDK_CONNECT_TIMEOUT_S = 1
SDK_READ_TIMEOUT_S = 2
SDK_MAX_ATTEMPTS = 2


def table_name() -> str:
    return os.environ["TABLE_NAME"]


GUEST_IDLE_TIMEOUT_S = 24 * 3600  # Guest idle timeout (FR-4)
GUEST_MAX_LIFETIME_S = 7 * 24 * 3600  # Guest maximum lifetime (FR-4)
MAX_TITLE_CHARS = 128  # Maximum title length
GUEST_REQUEST_CAP = 100  # Guest request cap: oldest removed first (FR-5)
BINS_PER_IP_PER_HOUR = 10  # Guest bins created per IP (FR-5)
IDEMPOTENCY_WINDOW_S = 5 * 60  # a retried creation is answered from the record (04 rules)
TICKET_LIFETIME_S = 20  # a push ticket is valid for a few seconds (ADR-0006)
CONNECTION_MAX_S = 2 * 3600  # API Gateway closes every WebSocket connection after 2 hours
PUSH_MAX_CONNECTIONS = 10  # push fan-out: the bin's 10 newest (also push_fan_out in Terraform)
# Push time limit (1 s): each send gives up after these, and sends run in parallel.
PUSH_CONNECT_TIMEOUT_S = 0.5
PUSH_READ_TIMEOUT_S = 0.5
LIST_LIMIT_MAX = 100  # equals the guest request cap: one call loads the whole bin (ADR-0016)
LIST_LIMIT_DEFAULT = 50
