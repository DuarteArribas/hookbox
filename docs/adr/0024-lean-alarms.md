# ADR-0024: A lean set of alarms, within CloudWatch's free tier

- **Status:** Accepted
- **Date:** 2026-11-30
- **Refines:** [ADR-0013](0013-observability-cloudwatch.md)

## Context

[NFR-12](../02-requirements.md#non-functional-requirements) asks for alerts on errors, latency and throttling, reaching the operator within 5 minutes. [ADR-0013](0013-observability-cloudwatch.md) lists alarms for prod only, using CloudWatch.

CloudWatch's free tier covers 10 alarm metrics a month across the account; each further metric costs $0.10 a month, and an alarm using metric math is charged for every metric in it. The spend fuse already uses four (two alarms in each environment). Capture and the page API share one HTTP API, and per-route API metrics ("detailed metrics") cost extra.

## Decision drivers

- An alert within 5 minutes for errors, latency and throttling ([NFR-12](../02-requirements.md#non-functional-requirements)).
- Running cost about $0/month ([NFR-11](../02-requirements.md#non-functional-requirements)).
- A failure in `fuse` must not be silent (backlog M9-1).

## Options considered

1. **Full, prod only:** an error alarm per function, plus API errors, latency, throttling and table throttling. About 8 metrics: names the broken function, about $0.20 a month over the free tier.
2. **Lean, prod only:** errors at the API level (where function failures surface), `fuse` errors on their own, capture latency, a client-error surge, and table write throttling. 6 metrics: exactly the free tier.
3. **Full, in dev and prod:** about 16 metrics, about $1.20 a month, over the $1 budget.

## Decision

**Option 2.** Six alarms in prod, all through the alarm topic, all judged on one-minute datapoints over the last five minutes:

| Alarm | Metric | Fires when |
| --- | --- | --- |
| `http-5xx` | HTTP API `5xx` | 3 or more a minute, in 2 of 5 minutes |
| `http-4xx-surge` | HTTP API `4xx` | 300 or more a minute, in 3 of 5 minutes |
| `ws-execution-errors` | WebSocket API `ExecutionError` | any, in 2 of 5 minutes |
| `fuse-errors` | `fuse` Lambda `Errors` | any |
| `capture-latency` | `capture` Lambda `Duration` p95 | 3 s or more, in 3 of 5 minutes |
| `dynamodb-write-throttles` | table `WriteThrottleEvents` | any |

- The WebSocket alarm uses `ExecutionError` (failures to run `push`), not `IntegrationError`, which also counts `push`'s deliberate `403` for a bad ticket.
- The latency threshold sits above the accepted cold-start p95 of about 2.5 s ([ADR-0019](0019-accept-cold-starts.md)), so a cold start alone doesn't alert.
- The billing alarm in ADR-0013 is the monthly budget in `infra/bootstrap` ([NFR-11](../02-requirements.md#non-functional-requirements)).
- Thresholds are a starting point, to be tuned from what prod really sees.

## Consequences

- **Good:** errors, latency and throttling alert within minutes, at no cost.
- **Good:** a `fuse` failure alerts on its own.
- **Bad:** an API alarm doesn't say which function failed, or whether it was capture or the page API. The logs and the dashboard ([backlog M9-2](../backlog.md)) answer that.
- **Bad:** table read throttling and `capture`'s own errors without a 5xx aren't watched.
- **Bad:** dev has no alarms beyond the spend fuse.
- **Bad:** a new alarm metric anywhere in the account now costs $0.10 a month.

## Reversal trigger

If an incident takes too long to locate because an alarm doesn't name the function, or if prod's traffic shows the thresholds are wrong.
