# ADR-0014: One Lambda function per job

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

All compute runs on Lambda behind API Gateway ([ADR-0002](0002-serverless-architecture.md)). There are three kinds of work, with different traffic, risks and permissions:

- **Capture:** public, unauthenticated, called by any webhook sender. Has its own latency target ([NFR-1](../02-requirements.md#non-functional-requirements)) and is the path most exposed to floods ([ADR-0005](0005-capture-path.md)).
- **Page API:** called by the page with a view token: create a bin, list and read requests, delete, rotate, issue push tickets.
- **Push connections:** the WebSocket API's connect and disconnect events ([ADR-0006](0006-push-websocket-tickets.md)).

Each Lambda function has its own **execution role** (what it may access), its own metrics and logs, and its own cold starts.

## Decision drivers

- **D3:** capture latency, including cold starts.
- **D5:** a flood on the capture path must not take the rest of the system down with it.
- **D7:** least privilege: each piece of code can only reach what it needs.
- Few moving parts.

## Options considered

1. **One function for everything:** a single function routes internally between capture, API and WebSocket events.
2. **One function per job:** capture, page API, push connections.
3. **One function per route:** a separate function for every endpoint.

## Decision

**Option 2, one function per job.**

| Function | Called by | Does |
| --- | --- | --- |
| `capture` | HTTP API, capture URL route | The capture steps in [ADR-0005](0005-capture-path.md), including the inline push |
| `api` | HTTP API, the page's JSON routes | Bins, requests, deletes, rotation, push tickets |
| `push` | WebSocket API, connect and disconnect | Checks and consumes the ticket, stores or removes the connection |

- Each function has its own execution role. For example, only `capture` may send messages to WebSocket connections, and `push` can't read request bodies.
- Code shared between functions (data access, token handling, logging) lives in one shared package that is bundled into each function at build time.
- Route-level detail belongs to the API design (Phase 4).

## Consequences

- **Good:** capture is isolated. It has its own errors, latency and throttles in CloudWatch ([ADR-0013](0013-observability-cloudwatch.md)), and a bug or load in the page API can't affect it.
- **Good:** smaller permission sets per function.
- **Bad:** three functions to define in Terraform and deploy instead of one.
- **Bad:** each function has its own cold starts. Page traffic doesn't keep the capture function warm, and vice versa.

## Reversal trigger

- If cold starts on rarely used functions become a measurable problem for NFR-1: merge functions or keep the capture function warm.
- If one function's permissions or code grow much broader than its siblings: split it further.
