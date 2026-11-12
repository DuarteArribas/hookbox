# ADR-0013: Observability with CloudWatch only

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Errors, latency and throttling must be measured per endpoint, and an alert must reach the operator within 5 minutes when errors spike ([NFR-12](../02-requirements.md#non-functional-requirements)). Captured content must never appear in logs ([NFR-9](../02-requirements.md#non-functional-requirements)). Cost must stay close to zero, with a billing alert ([NFR-11](../02-requirements.md#non-functional-requirements)). All compute is serverless ([ADR-0002](0002-serverless-architecture.md)).

## Decision drivers

- **D4:** running cost close to zero.
- Alerting within 5 minutes, and no captured content in logs.
- Few moving parts.

## Options considered

1. **CloudWatch only:** AWS's built-in metrics, logs, alarms and dashboards. Notifications through SNS.
2. **CloudWatch + Grafana Cloud:** CloudWatch collects the data; Grafana Cloud (free tier) displays dashboards. A second vendor and an AWS role for it to read through.
3. **Self-hosted Prometheus and Grafana:** needs an always-on server, which ADR-0002 rules out.

## Decision

**Option 1, CloudWatch only.**

- **Metrics:** the built-in metrics of Lambda (errors, duration, throttles), API Gateway (requests, 4xx, 5xx, latency) and DynamoDB (throttled requests). Hookbox-specific counts (captures stored, rejected by limit, push failures) come from **structured logs** rather than extra metric API calls.
- **Logs:** structured JSON, one line per event. They record *that* something happened (bin ID, size, status, latency), never headers, bodies or tokens. Log groups have a short retention period, which limits both cost and exposure.
- **Alarms** (per environment, alerting only for `prod`), notifying the maintainer by email through SNS:
  - capture endpoint 5xx rate or Lambda errors above a threshold,
  - capture latency p95 above the target ([NFR-1](../02-requirements.md#non-functional-requirements)),
  - a surge of `429` throttling (a flood in progress),
  - DynamoDB throttling,
  - a **billing alarm** on estimated charges (billing metrics live in us-east-1, see [ADR-0010](0010-region-us-east-1.md)).
- **Dashboard:** one CloudWatch dashboard per environment for the capture path and the API.
- Thresholds and evaluation periods are set in the security and cost review (Phase 5) and validated during operations.

Grafana's dashboards are nicer, but add a second vendor and account for a small system.

## Consequences

- **Good:** nothing extra to run or pay for at this scale. Everything is defined in Terraform alongside the resources it watches.
- **Bad:** CloudWatch dashboards and log queries are less pleasant than Grafana.
- **Bad:** no distributed tracing for now. Each function's logs are separate, so following one request across functions relies on a shared request ID in the logs.

## Reversal trigger

If dashboards or log queries become a real obstacle during operations, add Grafana Cloud on top of CloudWatch. If cross-function debugging becomes hard, add tracing (AWS X-Ray).
