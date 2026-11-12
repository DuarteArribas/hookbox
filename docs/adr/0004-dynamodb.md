# ADR-0004: DynamoDB as the database

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Hookbox stores bins, captured requests, guest and account users, and push connection IDs. The capture service writes on every webhook and must not acknowledge a request it hasn't stored. Data expires (guest bins, retention), and per-bin and per-IP counters are needed for rate limiting. All compute is Lambda ([ADR-0002](0002-serverless-architecture.md)).

The main queries are few and known in advance: the newest requests of a bin, the bin for a capture token, the open connections of a bin, and the bins of a user.

## Decision drivers

- **D2:** a `200` reply means the request is stored, so the database must be ready at any moment.
- **D3:** capture p95 under 300 ms.
- **D4:** running cost about $0/month.
- **D5 / D6:** rate-limit counters, and expiry that's never shown late.

## Options considered

1. **DynamoDB:** managed key-value/document store, billed per request, with built-in TTL, conditional writes and change streams. No joins, no SQL, no cascading deletes.
2. **Aurora Serverless v2 (PostgreSQL):** relational, flexible SQL queries, cascades. Runs inside a VPC, so Lambdas would need VPC access (NAT gateway or endpoints, which are paid) or the slower HTTPS Data API. Can pause when idle, but resuming takes seconds.
3. **RDS PostgreSQL:** always-on instance, billed hourly. Excluded by the cost target.

## Decision

**Option 1, DynamoDB, in on-demand (pay-per-request) capacity mode.**

- It's always ready with low write latency (D2, D3), costs nothing when idle (D4), and needs no VPC.
- TTL handles background expiry. Reads also filter out expired items (D6).
- Conditional writes support rate-limit counters and retry-safe creation without a separate cache (D5).
- **On-demand rather than provisioned capacity:** the free provisioned allowance is too small for large captures, which would be throttled. On-demand costs cents at our load.
- **Request bodies are stored inside the items** (the body size limit fits within the item size limit). No separate object storage for now.

The relational option's strengths are real (familiar SQL, flexible queries, cascades, a simple local setup). They're outweighed by its VPC cost and its resume delay, both of which hit drivers directly.

## Consequences

- **Good:** near-zero cost, no servers, built-in expiry and counters.
- **Bad: tables are designed around access patterns.** New kinds of queries may need a new index or a different key design.
- **Bad: no cascading deletes or joins.** Deleting a bin or account means deleting its items explicitly (or via TTL).
- **Bad: quota accounting must be maintained by us.** A running total per account, kept correct even when TTL deletes items in the background.
- **Bad:** large items cost more per write, and push messages can't carry full bodies (WebSocket message limit), so pages fetch full bodies through the API.

## Reversal trigger

- If the body size limit grows close to the item size limit, or large-body costs become noticeable: move bodies above a threshold to S3.
- If future features need flexible queries that don't fit the key design, revisit the relational option.
