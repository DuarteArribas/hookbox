# ADR-0019: Keep serverless capture and accept cold starts

- **Status:** Accepted
- **Date:** 2026-11-21
- **Reviews:** [ADR-0002](0002-serverless-architecture.md) (its reversal trigger)

## Context

ADR-0002's reversal trigger says: if the measured capture p95 stays well above 300 ms because of cold starts, revisit the serverless decision. Milestone M3-12 measured capture in dev (Python 3.15, arm64, 256 MB), server-side, from the function's `REPORT` lines:

| | Requests | p50 | p95 | Worst |
| --- | --- | --- | --- | --- |
| Warm | 61 | 132 ms | 162 ms | 240 ms |
| Cold | 12 | 1,927 ms | 2,473 ms | 2,473 ms |

At the expected traffic, execution environments are reclaimed between deliveries, so most captures are cold ([R-2](../07-risk-register.md#risks)). Senders wait far longer than this before treating a delivery as failed: GitHub 10 seconds ([04 sender behaviour](../04-detailed-design.md#sender-behaviour)).

## Decision drivers

- **D4:** running cost close to zero.
- **D3:** capture latency, as a target rather than a functional need: a slower reply loses no data and causes no retries.

## Options considered

1. **Restate NFR-1 and accept cold starts.**
2. **More memory** (CPU grows with memory), to shorten cold starts. Not measured.
3. **Provisioned concurrency** for one always-warm environment: about $2–3 a month, and bursts are still cold.
4. **A scheduled keep-warm call:** keeps at most one environment warm, and adds traffic and moving parts.
5. **Capture in a container:** an always-on service, which ADR-0002 rejected on cost.

## Decision

**Option 1.** Capture stays serverless. [NFR-1](../02-requirements.md#non-functional-requirements) is restated: warm captures keep the 300 ms p95 target, and cold starts of about 2.5 s are accepted.

## Consequences

- **Good:** no extra cost or moving parts; the target stays meaningful for warm traffic.
- **Bad:** at low traffic, most senders wait about 2–2.5 s for a reply.

## Reversal trigger

If a sender that matters times out on cold captures, or cold starts grow towards senders' timeouts: measure option 2 first, then consider option 3.
