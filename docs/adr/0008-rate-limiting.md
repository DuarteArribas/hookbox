# ADR-0008: Rate limiting: gateway throttling for the global ceiling, database counters for per-bin and per-IP limits

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

The requirements set three kinds of limits ([limits](../02-requirements.md#limits)):

- **Per bin:** a rate limit and a daily cap ([FR-8](../02-requirements.md#capture--v01)).
- **Per IP:** a limit on guest bins created ([FR-5](../02-requirements.md#guest-bin--v01)).
- **Global:** a ceiling on all capture traffic that per-bin and per-IP limits can't bypass, plus rate limiting on every public endpoint ([NFR-10](../02-requirements.md#non-functional-requirements)).

The capacity estimate showed that limits tied to one bin or IP can be multiplied by creating more bins or using more addresses, so only a global ceiling bounds the worst case. A managed cache such as Redis is excluded by cost (it would require network setup that the cost target excludes).

## Decision drivers

- **D5:** a global ceiling that per-bin limits can't bypass.
- **D4:** running cost close to zero. A flood must not become expensive.
- **D3:** checks must not slow down normal captures much.

## Options considered

1. **DynamoDB counters for every limit,** including one global counter.
2. **API Gateway throttling** (built in, before any code runs) for the global ceiling, and **DynamoDB counters** for per-bin and per-IP limits.
3. **A web application firewall** (rate-based rules) in front of the API. This would need the API to be served through CloudFront.

## Decision

**Option 2.**

- **Global ceiling and per-endpoint limits:** API Gateway throttling on all public routes. Requests over the limit are rejected with `429` **before any Lambda runs or any database write happens**, so a flood costs as little as possible.
- **Per bin and per IP:** atomic counters in DynamoDB, keyed by bin or IP plus the time window, with a condition on the limit and a TTL for cleanup. They need to know *which* bin or IP, so they live in application code ([ADR-0005](0005-capture-path.md), step 2).
- The values of the global ceiling and the endpoint limits are set in the security and cost review (Phase 5).

A single global DynamoDB counter was rejected for two reasons. Every rejected request would still run a function and write to the database, so the ceiling would cost money exactly when it's needed. And one item written by every capture is a hot key, which would itself be throttled under a flood.

## Consequences

- **Good:** floods above the global ceiling are stopped before our code runs.
- **Good:** one mechanism (DynamoDB counters) for all limits that need identity.
- **Bad:** two places to configure limits: Terraform for gateway throttling, application code for counters.
- **Bad:** traffic under the global ceiling but spread across many IPs and bins is only bounded by that ceiling.

## Reversal trigger

If distributed abuse below the global ceiling becomes a real cost or availability problem: add rate-based firewall rules (option 3).
