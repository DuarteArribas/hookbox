locals {
  # Every resource name starts with this (ADR-0011): hookbox-dev-...
  name_prefix = "hookbox-dev"

  # Global capture ceiling (limits table): all bins together.
  capture_ceiling = { rate = 10, burst = 50 }

  # Short retention limits both cost and exposure (ADR-0013).
  log_retention_days = 14
}
