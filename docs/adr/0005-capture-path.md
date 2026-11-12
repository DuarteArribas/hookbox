# ADR-0005: Capture path: synchronous, ordered writes, inline notify

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

The capture service receives every webhook sent to a capture URL ([FR-6](../02-requirements.md#capture--v01)). It must reject unknown tokens and over-limit traffic, store the request, update the bin, enforce caps, notify open pages, and reply to the sender. It runs as a Lambda behind API Gateway ([ADR-0002](0002-serverless-architecture.md)) and writes to DynamoDB ([ADR-0004](0004-dynamodb.md)).

Two platform facts shape the design:

- A Lambda can't reply and then keep working. Returning the response freezes its execution environment.
- DynamoDB transactions fail when another operation touches the same item at the same moment. Every capture for a bin touches that bin's rate counter, and senders often send bursts.

## Decision drivers

- **D2:** a `200` reply means the request is stored.
- **D3:** capture latency target, including cold starts.
- **D1:** push to open pages within the freshness target.
- **D5:** limits that reject floods cheaply.

## Options considered

**Buffering:**

1. Write directly to the database.
2. Put the request on a queue, reply, and store it asynchronously.

**Notification:**

1. Notify inline, inside the capture function.
2. Event-driven: the database's change stream triggers a separate notifier function.

**Writes:**

1. One transaction for all writes.
2. Separate writes, ordered so that any partial failure is harmless.

## Decision

**Direct writes, inline notify, separate ordered writes.** The capture function runs these steps in order:

| # | Step | On failure |
| --- | --- | --- |
| 1 | Look up the bin by capture token. Unknown or expired: `404` | — |
| 2 | Atomically increment the bin's rate/daily counter, with a condition on the limit. Over the limit: `429` + `Retry-After` | `503`: the sender retries |
| 3 | **Store the request** | `503`: the sender retries. The counter is one too high, so a `429` may come slightly early: harmless |
| 4 | Update the bin's last-activity time (sliding expiry) | Logged. Worst case, the bin expires slightly early |
| 5 | Evict the oldest requests if the bin's cap or the account quota is exceeded | Logged. The next capture evicts again (self-healing) |
| 6 | Notify the bin's open pages with a summary of the request. Time-boxed. Connections reported as gone are deleted | **Ignored**: the request is already stored |
| 7 | Reply `200 {"ok": true}` | — |

- **No queue:** at this traffic level, nothing is slower than its spikes. If storing fails, replying `503` makes the sender retry, so the sender's retry mechanism acts as the buffer.
- **Inline notify:** fewer moving parts and the lowest push latency. Step 6's time limit and error handling keep the push from affecting the sender's reply.
- **Separate writes:** a transaction would conflict on the shared counter item during bursts and turn normal traffic into errors. Ordering the writes keeps every partial failure harmless.

Cheap rejections (steps 1–2) come before the expensive write (step 3).

## Consequences

- **Good:** one function, no queue, no extra event pipeline. A `200` always means the request is stored.
- **Good:** bursts don't conflict, because counters use atomic increments.
- **Bad:** capture latency includes the push (step 6). It's bounded by the time limit, but it adds to NFR-1.
- **Bad:** counters and the activity time can be slightly off after a partial failure. This is accepted: counters reset every window, and the next activity or capture corrects the rest.

## Reversal trigger

- If measured capture p95 shows the push (step 6) or eviction (step 5) is a significant part of the latency target: move them to an event-driven notifier or background cleanup.
- If traffic grows to where the database can't keep up with spikes: add a queue in front of the write.
