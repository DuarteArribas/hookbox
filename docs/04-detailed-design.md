# 04: Detailed design

> **Phase:** 4, Detailed design · **Status:** Draft, in progress · **Last updated:** 2026-11-12
> Builds on [03-architecture.md](03-architecture.md). The API contract will live in `api/openapi.yaml` (step 3).

## Conventions

- Access patterns are numbered **AP-n** and follow the same stable-ID rules as requirements: never renumbered or reused.
- Every pattern links back to the requirement or decision that needs it. A pattern with no source shouldn't exist.

## Access patterns

DynamoDB tables are designed around the questions the application asks, so every read and write is listed here **before** the key design. A pattern that isn't listed may later be impossible or expensive to answer without redesigning the keys.

Patterns for v0.2 (power tools) are included even though they ship later: changing keys after data exists is costly, so the key design must leave room for them.

**Frequency:** **hot** = on every capture · **warm** = on page actions · **rare** = occasional visitor actions or housekeeping.

### Things stored (logical)

| Entity | What it is |
| --- | --- |
| **Bin** | The top-level item ([ADR-0015](adr/0015-guest-only-no-accounts.md)): capture token, view token, creation, activity and expiry times, request count |
| **Captured request** | One stored HTTP request, with its body, belonging to one bin |
| **Connection** | An open WebSocket connection watching one bin |
| **Ticket** | A single-use, short-lived pass to open a connection |
| **Counter** | A rate or daily count for one bin or one IP, in one time window |

### Capture (`λ capture`)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-1 | Find the bin for a capture token | R | hot | FR-6, ADR-0005 step 1 |
| AP-2 | Increment a bin's rate and daily counters, only if under the limit | W | hot | FR-8, ADR-0008 |
| AP-3 | Store a captured request in a bin | W | hot | FR-6, FR-7 |
| AP-4 | Find an earlier request in the same bin by the sender's delivery ID | R | hot (when the header is present) | FR-34 |
| AP-5 | Update a bin's last-activity and expiry times | W | hot | FR-4 |
| AP-6 | Know how many requests a bin holds, and find its oldest ones | R | hot | FR-5 |
| AP-7 | Delete specific requests (eviction) | W | hot (when over the cap) | FR-5 |
| AP-8 | List the open connections watching a bin | R | hot | ADR-0006 |
| AP-9 | Delete a connection reported as gone | W | rare | ADR-0006 |

### Page API (`λ api`)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-10 | Create a bin, at most once per creation attempt (retry-safe) | W | rare | FR-1 |
| AP-11 | Increment an IP's bin-creation counter, only if under the limit | W | rare | FR-5 |
| AP-12 | Check that a view token opens a given bin | R | warm (every page call) | NFR-7, ADR-0009 |
| AP-13 | List a bin's requests, newest first, 50 at a time, hiding expired ones | R | warm | FR-10, FR-12, FR-14 |
| AP-14 | List a bin's requests, oldest first | R | warm | FR-10 |
| AP-15 | List a bin's requests newer than a given one (gap fill after reconnect) | R | warm | ADR-0006 |
| AP-16 | Filter a bin's requests by method, sender or time range | R | warm | FR-11 |
| AP-17 | Get one request in full | R | warm | FR-17, FR-18, FR-19 |
| AP-18 | Rename a request | W | rare | FR-15 |
| AP-19 | Delete one request | W | rare | FR-13 |
| AP-20 | Delete all requests in a bin, keeping the bin | W | rare | FR-13 |
| AP-21 | Replace a guest bin: delete it and its requests, create a new one | W | rare | FR-3 |
| AP-22 | Record a page visit as activity | W | warm | FR-4 |
| AP-23 | Store a push ticket with a short expiry | W | warm | ADR-0006 |

### Push connections (`λ push`)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-24 | Consume a ticket: read and delete it in one step, so it works only once | W | warm | ADR-0006 |
| AP-25 | Store a connection for a bin, with an expiry | W | warm | ADR-0006 |
| AP-26 | Delete a connection on disconnect | W | warm | ADR-0006 |

### Power tools (v0.2)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-27 | Read a bin's custom response settings | R | hot | FR-31 |

FR-32 (signature verification) runs in the browser and needs no storage.

### Not access patterns

- **Expiry** is done by DynamoDB TTL and read-time filtering ([ADR-0007](adr/0007-expiry-ttl.md)). No code scans for expired items.
- **Read/unread for guests** lives in the browser (FR-9), so it never reaches the database.

## Key design

*Step 2, not started.*

## API contract

*Step 3, not started.*

## Errors and limits

*Step 4, not started.*

## Flows: reads, failures, retries

*Step 5, not started.*
