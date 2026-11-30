locals {
  # Every resource name starts with this (ADR-0011): hookbox-dev-..., hookbox-prod-...
  name_prefix = "hookbox-${var.environment}"

  # Global capture ceiling (limits table): all bins together.
  capture_ceiling = { rate = 10, burst = 50 }

  # Push fan-out (limits table): a capture reaches at most this many connections.
  # Must match PUSH_MAX_CONNECTIONS in app/src/hookbox/config.py.
  push_fan_out = 10

  # Page API throttle (limits table): one shared rate per route, for all visitors.
  page_throttles = {
    read   = { rate = 5, burst = 20 }
    create = { rate = 1, burst = 5 }
    ticket = { rate = 0.5, burst = 5 }
    change = { rate = 2, burst = 5 }
  }

  # Every page route and its throttle class.
  page_routes = {
    "POST /bins"                                = "create"
    "GET /bins/{binId}"                         = "read"
    "DELETE /bins/{binId}"                      = "change"
    "GET /bins/{binId}/requests"                = "read"
    "DELETE /bins/{binId}/requests"             = "change"
    "GET /bins/{binId}/requests/{requestId}"    = "read"
    "PATCH /bins/{binId}/requests/{requestId}"  = "change"
    "DELETE /bins/{binId}/requests/{requestId}" = "change"
    "POST /bins/{binId}/tickets"                = "ticket"
  }

  # The site's CSP allows any API Gateway API in the region, not only ours:
  # naming ours would make a Terraform cycle (ADR-0020). wss: the live connection.
  api_connect_src = "https://*.execute-api.us-east-1.amazonaws.com wss://*.execute-api.us-east-1.amazonaws.com"

  # Short retention limits both cost and exposure (ADR-0013).
  log_retention_days = 14
}
