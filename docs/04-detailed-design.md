# 04: Detailed design

> **Phase:** 4, Detailed design · **Status:** Approved (2026-11-18), revised during Phase 7 (no keep-alive, connection key) · **Last updated:** 2026-11-24
> Builds on [03-architecture.md](03-architecture.md). The HTTP API contract is in [api/openapi.yaml](api/openapi.yaml).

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
| **Captured request** | One stored HTTP request, with its body, belonging to one bin. Stored as a summary and a detail item ([items](#items)) |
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
| AP-9 | Delete a connection reported as gone (the main way stale connections are removed) | W | warm | ADR-0006 |

### Page API (`λ api`)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-10 | Create a bin, at most once per creation attempt (retry-safe) | W | rare | FR-1 |
| AP-11 | Increment an IP's bin-creation counter, only if under the limit | W | rare | FR-5 |
| AP-12 | Get a bin and check that the view token opens it (also gives the page its deadlines and request count) | R | warm (every page call) | NFR-7, FR-4, ADR-0009 |
| AP-13 | List a bin's requests, newest first, a page at a time (a page can hold the whole bin), hiding expired ones | R | warm | FR-10, FR-12, FR-14 |
| AP-14 | List a bin's requests, oldest first | R | warm | FR-10 |
| AP-15 | ~~List a bin's requests newer than a given one (gap fill after reconnect)~~ Withdrawn: the page re-lists the bin on reconnect ([ADR-0016](adr/0016-relist-on-reconnect.md)) | — | — | ADR-0006 |
| AP-16 | ~~Filter a bin's requests by method, sender or time range~~ Done in the browser, see below | — | — | FR-11 |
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
| AP-26 | ~~Delete a connection on disconnect~~ Withdrawn: cleanup is lazy, see below | — | — | ADR-0006 |

`λ api` also uses AP-8 and AP-9 when a bin is replaced:

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-28 | Delete all connections watching a bin when the bin is replaced | W | rare | FR-3, ADR-0006 |

### Power tools (v0.2)

| ID | Pattern | R/W | Frequency | From |
| --- | --- | --- | --- | --- |
| AP-27 | Read a bin's custom response settings | R | hot | FR-31 |

FR-32 (signature verification) runs in the browser and needs no storage.

### Not access patterns

- **Expiry** is done by DynamoDB TTL and read-time filtering ([ADR-0007](adr/0007-expiry-ttl.md)). No code scans for expired items.
- **Disconnects are not handled.** The WebSocket API only calls `λ push` on connect. A connection record stays until a push to it reports it gone (AP-9) or its TTL passes, and reads skip connections past their expiry. The cost is one failed push per stale connection, once, so pushes to a bin's connections are sent in parallel and stay within the push time limit ([ADR-0005](adr/0005-capture-path.md) step 6). This refines [ADR-0014](adr/0014-lambda-function-per-job.md): `push` handles connect only.
- **Read/unread** lives in the browser (FR-9), so it never reaches the database.
- **Sorting unread first and filtering** by method, sender or time range (FR-10, FR-11) happen in the browser over the loaded requests. A bin holds at most the guest request cap ([limits](02-requirements.md#limits)), so the page can load all of them. The server only lists newest first and oldest first (AP-13, AP-14).

## Key design

### One table

All items live in **one DynamoDB table** per environment (`hookbox-<env>-data`), using **single-table design**: each item type has its own key prefix (`BIN#`, `REQ#`, …), so types never collide.

- A bin's own record, its requests and its connections share one partition key, so one Query reads any sorted slice of them (an **item collection**).
- The other types (pointers, tickets, counters) are looked up alone, by an exact key. They would work equally well in separate tables. Keeping them in the same table means one table, one TTL setting and one set of alarms to manage.

### Items

| Item | PK | SK | Main attributes | Patterns |
| --- | --- | --- | --- | --- |
| Capture-token pointer | `TOKEN#<capture token>` | `TOKEN` | `binId`, `ttl` | AP-1 |
| Bin | `BIN#<binId>` | `META` | `viewTokenHash`, `captureToken`, `createdAt`, `lastActivityAt`, `idleExpiresAt`, `maxExpiresAt`, `requestCount`, `ttl` | AP-5, AP-6, AP-12, AP-22 |
| Request summary | `BIN#<binId>` | `REQ#<requestId>` | see below | AP-3, AP-4, AP-7, AP-13, AP-14, AP-17–21 |
| Request detail | `BIN#<binId>` | `BODY#<requestId>` | see below | AP-3, AP-7, AP-17, AP-19–21 |
| Connection | `BIN#<binId>` | `CONN#<connect time, ms, 13 digits>#<connectionId>` | `connectionId`, `connectedAt`, `expiresAt`, `ttl` | AP-8, AP-9, AP-25, AP-28 |
| Ticket | `TICKET#<ticket>` | `TICKET` | `binId`, `expiresAt`, `ttl` | AP-23, AP-24 |
| Idempotency record | `IDEM#<idempotency key>` | `IDEM` | `binId`, `response` (the original creation response, view token included), `expiresAt`, `ttl` | AP-10 |
| Bin counter | `COUNTER#BIN#<binId>#<window>` | `COUNTER` | `count`, `ttl` | AP-2 |
| IP counter | `COUNTER#IP#<ip>#<window>` | `COUNTER` | `count`, `ttl` | AP-11 |

**A captured request is stored as two items** with the same request ID, so that listing never reads bodies. DynamoDB charges for whole items read, even when only some attributes are returned, and a single Query reads at most 1 MB ([DynamoDB docs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Other.html#Query.CapacityUnits)):

- **Summary** (`REQ#`, a few hundred bytes): `method`, `path`, `contentType`, `bodySize`, `truncated`, `sourceIp`, `protocol`, `receivedAt`, `processingMs`, `sender`, `title`, `retryOf` (optional), `deliveryKey` (optional), `ttl`. This is everything the list and the push message show (`RequestSummary` in the OpenAPI file). `contentType` and `sender` are worked out from the headers at capture.
- **Detail** (`BODY#`, up to the body size limit plus headers): `query`, `headers` (a list of name/value pairs, in the order delivered; names lowercase and repeated headers combined, see [FR-6](02-requirements.md#capture--v01)), `body` (binary), `ttl`.

A full bin's summaries normally fit in one Query.

**Identifiers:**

- `binId`: random, server-generated. Used in API paths and logs. It is never the capture token, so the secret doesn't spread into logs and other items.
- `requestId`: a **ULID**. It starts with a timestamp, so requests sort by arrival time, and ends with random bits, so two requests in the same millisecond never collide.
- Capture tokens, view tokens and tickets: at least 128 random bits ([FR-1](02-requirements.md#guest-bin--v01)). Only the view token's **SHA-256 hash** is stored.

### Index

| Index | PK | Projection | Patterns |
| --- | --- | --- | --- |
| `byDelivery` (GSI) | `deliveryKey` = `<binId>#<sender delivery ID>` | Keys only | AP-4 |

The index is **sparse**: only requests that carry a delivery ID have `deliveryKey`, so only they appear in it. It is eventually consistent, which is acceptable: retries arrive minutes or more after the original, and a missed match only loses the "retry of" label ([FR-34](02-requirements.md#inspector--v01)), never data.

### How each pattern is answered

| Pattern | Operation |
| --- | --- |
| AP-1 | GetItem `TOKEN#<token>`, then GetItem `BIN#<binId>` / `META` |
| AP-2, AP-11 | UpdateItem on the counter for the current window: add 1, **only if** the count is under the limit or the item doesn't exist yet. A new window is a new key, so counters reset by themselves |
| AP-3 | PutItem `BODY#<ulid>`, then PutItem `REQ#<ulid>`, each **only if** its key doesn't exist (a retried write can never store the same request twice) |
| AP-4 | Query `byDelivery` for `<binId>#<delivery ID>` |
| AP-5, AP-6 | One UpdateItem on `META`: set the activity and expiry times, add 1 to `requestCount`, **only if** the bin exists |
| AP-7 | Query `REQ#` ascending to find the oldest, delete each one's `REQ#` and `BODY#`, subtract from `requestCount` |
| AP-8 | Query `BIN#<binId>`, `begins_with CONN#`, **newest first, at most the push fan-out limit** ([limits](02-requirements.md#limits)), skipping expired connections. The sort key starts with the connect time (revised in Phase 7), so the query reads only the connections it pushes to |
| AP-10 | Transaction: put `META`, the token pointer and the idempotency record, each **only if** it doesn't exist. If the idempotency record already exists and hasn't expired, return its stored `response` instead of creating a bin |
| AP-12 | GetItem `META`, then check expiry and compare the token's hash in constant time. Missing, expired or mismatched: `404` ([NFR-7](02-requirements.md#non-functional-requirements)) |
| AP-13, AP-14 | Query `BIN#<binId>`, `begins_with REQ#`, descending or ascending, up to the requested page size |
| AP-17 | BatchGetItem `REQ#<requestId>` and `BODY#<requestId>`, in one call |
| AP-18 | UpdateItem `title`, **only if** the request exists |
| AP-19 | DeleteItem `REQ#<requestId>`, returning the old item, and DeleteItem `BODY#<requestId>`. Subtract from `requestCount` only if the summary was deleted |
| AP-20, AP-21, AP-28 | Query the bin's `REQ#` or `CONN#` items and delete them in batches; each `REQ#` is deleted with its `BODY#`, whose key is known from the summary, so bodies are never read to delete them. AP-21 also deletes `META` and the token pointer, then creates a new bin |
| AP-23 | PutItem `TICKET#<ticket>` |
| AP-24 | DeleteItem `TICKET#<ticket>` **only if** it exists, returning the old item. The first attempt gets the bin ID; any concurrent attempt fails. A ticket past `expiresAt` is refused even if TTL hasn't removed it |
| AP-25 | PutItem `CONN#<connectionId>` in the bin's partition |

### Rules

- **Every update to an item that should exist** carries `attribute_exists(PK)`. DynamoDB's UpdateItem otherwise creates missing items (an upsert), which would leave partial "ghost" items behind.
- **TTL removes, reads hide.** Every item that expires has a `ttl` attribute (epoch seconds), the only TTL attribute of the table. Reads compare expiry times themselves, because TTL deletion happens some time later ([ADR-0007](adr/0007-expiry-ttl.md)).
- **Bin expiry:** `ttl` is the earlier of `idleExpiresAt` and `maxExpiresAt`, recomputed on each activity. Requests get `ttl` = the bin's `maxExpiresAt`.
- **Creating a bin** writes `META`, the token pointer and the idempotency record in one transaction, so none exists without the others. Creation is rare, so transaction conflicts aren't a concern here.
- **Retry-safe creation** ([FR-1](02-requirements.md#guest-bin--v01)): the page generates a random idempotency key once per creation attempt and resends it on every retry. A retry gets the original response back, including the view token, so the idempotency record holds that token in plain text. This is the one exception to storing only token hashes. It is accepted because the record is logically valid for a short time only (a few minutes), the table is encrypted at rest ([NFR-8](02-requirements.md#non-functional-requirements)), and only the application's roles can read it. Physical deletion follows TTL, so the record may stay stored somewhat longer.
- **Reads of the table are strongly consistent.** DynamoDB reads are eventually consistent by default, so a read just after a write can miss it. For example, a page fetching a request it was just pushed could get `404`, and a bin read right after its creation could look missing. Strong reads cost twice as much, which is still tiny at our load ([DynamoDB docs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/HowItWorks.ReadConsistency.html)). The `byDelivery` index can't be read strongly, which is accepted ([index](#index)).
- **Detail first, then summary** (AP-3). Only summaries are listed, so a request becomes visible when its summary is written. If the summary write fails, the detail is an invisible leftover that TTL removes, and `capture` replies `503`. A transaction was considered and rejected: it charges twice per KB, which doubles the largest cost of a capture under attack ([ADR-0017](adr/0017-spend-fuse.md)).
- **A failed "only if new" condition on a request's own key counts as success.** The request ID is generated by this capture, so the only earlier writer can be an SDK retry of this same write that succeeded but whose reply was lost. Deletes remove the summary first: if the detail delete then fails, the leftover body is invisible (nothing lists `BODY#` items) and TTL removes it.
- **`requestCount`** is a maintained total, because counting items in DynamoDB reads them all. It can only drift low by one (request stored, `META` update failed). That's harmless: the bin briefly holds one request over the cap.
- **Cursors carry only the sort key.** The partition key is always rebuilt from the bin ID that passed AP-12, so a cursor taken from another bin can't redirect a query ([TM-6](05-threat-model.md#tokens-and-access)).
- **Not filtered on the server:** sorting by unread and filtering by method, sender or time happen in the browser ([access patterns](#not-access-patterns)).

The counter window format and the rate-limit algorithm are set in [errors and limits](#errors-and-limits).

## API contract

The HTTP API is specified in [api/openapi.yaml](api/openapi.yaml) (OpenAPI 3.1).

### Choices

- **Nested routes** (`/bins/{binId}/requests/{requestId}`). They mirror the keys: a request can only be found with its bin ID, and every call is checked against a bin (AP-12).
- **Errors** use Problem Details ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)), media type `application/problem+json`, on every endpoint including capture.
- **Retry-safe creation** uses an `Idempotency-Key` header ([key design rules](#rules)).
- **Bodies travel as base64** in JSON, because they can be binary. The page decodes and formats them.
- **The capture URL** returned to the page is built from the domain the page called (`requestContext.domainName`), so it needs no configuration and follows the API's address.

### Routes

| Method and path | Who calls it | Patterns |
| --- | --- | --- |
| `ANY /h/{captureToken}` and `ANY /h/{captureToken}/{subPath}` | Senders | AP-1 to AP-9 |
| `POST /bins` | Page | AP-10, AP-11 |
| `GET /bins/{binId}` | Page | AP-12, AP-22 |
| `DELETE /bins/{binId}` | Page ("New URL" = this, then `POST /bins`) | AP-21, AP-28 |
| `GET /bins/{binId}/requests` | Page | AP-13, AP-14 |
| `DELETE /bins/{binId}/requests` | Page | AP-20 |
| `GET /bins/{binId}/requests/{requestId}` | Page | AP-17 |
| `PATCH /bins/{binId}/requests/{requestId}` | Page | AP-18 |
| `DELETE /bins/{binId}/requests/{requestId}` | Page | AP-19 |
| `POST /bins/{binId}/tickets` | Page | AP-23 |

Both capture URL shapes are served by **one** API Gateway route, `ANY /h/{proxy+}`, and `capture` splits the token from the sub-path itself. API Gateway throttles each route separately, so two routes would each get the global capture ceiling and double it ([NFR-10](02-requirements.md#non-functional-requirements)); one route keeps it a single shared limit.

`GET /bins/{binId}` restarts the idle timer, because opening the page counts as activity (FR-4). It changes only a bookkeeping time, not anything the visitor sees as data, in the same way as a "last seen" time.

### WebSocket messages

OpenAPI only describes request/response HTTP, so the WebSocket API is described here.

- **Connect:** `wss://<websocket address>/?ticket=<ticket>`, using the URL returned by `POST /bins/{binId}/tickets`. An invalid, used or expired ticket is refused.
- **Server to page**, one message per captured request:

  ```json
  { "type": "request.captured", "request": { "...": "a RequestSummary, as in the OpenAPI file" } }
  ```

- The page sends nothing, not even keep-alive pings ([reconnecting](#reconnecting)). Full requests are fetched through the HTTP API.

## Errors and limits

### Platform choices

- **Lambda event format 2.0** for the HTTP API. It passes the query string exactly as sent. Header names arrive lowercase and repeated headers combined, which [FR-6](02-requirements.md#capture--v01) accepts. (Format 1.0 keeps repeated headers apart but only passes the query string parsed, losing its exact form.)
- Requests over the [platform request limits](02-requirements.md#limits) are rejected before any function runs ([FR-7](02-requirements.md#capture--v01)).

### Rate limits and caps

Every limit is a **fixed-window counter**: an item whose key contains the window, incremented with "add 1 only if under the limit" (AP-2, AP-11). A new window is a new key, so counts reset by themselves, and TTL removes old windows. Windows are calendar periods in UTC.

| Limit ([limits table](02-requirements.md#limits)) | Counter key | Window | Maximum |
| --- | --- | --- | --- |
| Per-bin burst | `COUNTER#BIN#<binId>#S#<yyyymmddHHMMSS>` | 1 second | 50 |
| Per-bin sustained rate | `COUNTER#BIN#<binId>#M#<yyyymmddHHMM>` | 1 minute | 600 (10 per second) |
| Captures per bin per day | `COUNTER#BIN#<binId>#D#<yyyymmdd>` | 1 day | 1,000 |
| Guest bins created per IP | `COUNTER#IP#<ip>#H#<yyyymmddHH>` | 1 hour | 10 |

- **Two windows approximate the token bucket** of "10 per second, bursts of 50": the 1-second window allows a burst, the 1-minute window holds the average. An exact token bucket would read and rewrite one item on every capture, and concurrent captures in a burst would conflict on it.
- **Fixed windows allow a double burst at a boundary.** For example, a bin can use its daily cap just before midnight UTC and again just after. Accepted: the global ceiling ([NFR-10](02-requirements.md#non-functional-requirements)) bounds the total.
- **Order:** the counters are checked second, minute, day. If a later one refuses, the earlier ones have already counted the request, so a bin may be refused slightly early. Harmless, in the same way as [ADR-0005](adr/0005-capture-path.md) step 2.
- **`Retry-After`** is the number of seconds until the refusing window ends.
- A retried bin creation with an existing idempotency key is answered from the idempotency record **before** the IP counter, so retries don't use up the IP's allowance.

**Page API** ([NFR-10](02-requirements.md#non-functional-requirements)): the page's routes are limited by **API Gateway throttling per route**, one shared rate for all visitors together ([page API throttle](02-requirements.md#limits)). No counters, no writes. The trade-off: one aggressive client can slow the page for everyone until its burst passes. Accepted because the page is best effort ([NFR-4](02-requirements.md#non-functional-requirements)) and the throttle's purpose is bounding cost. Bin creation keeps its per-IP counter as well. The push ticket route's rate also bounds open connections: at most that rate × the 2-hour connection limit can be open at once (Little's law).

**Spend fuse** ([ADR-0017](adr/0017-spend-fuse.md)): rate limits bound speed, not totals. A usage alarm shuts every public route when usage passes the [spend fuse](02-requirements.md#limits).

### Error responses

Every error that Hookbox's own code returns is a Problem Details body ([RFC 9457](https://www.rfc-editor.org/rfc/rfc9457)). `type` identifies the kind of error; clients check it, never the text. The `type` values are relative URIs that don't need to resolve to a page.

| `type` | Status | When |
| --- | --- | --- |
| `/problems/not-found` | 404 | The bin or request doesn't exist, has expired, or the view token is missing or wrong. The text is the same in every case ([NFR-7](02-requirements.md#non-functional-requirements)) |
| `/problems/invalid-request` | 400 | Malformed JSON, an invalid parameter, a missing `Idempotency-Key`, a title that's too long. `detail` says which |
| `/problems/rate-limited` | 429 | A Hookbox counter refused the request (per-bin or per-IP). Sent with `Retry-After` |
| `/problems/unavailable` | 503 | Storage failed; the caller should retry. On capture this is what makes the sender retry ([ADR-0005](adr/0005-capture-path.md)) |
| `/problems/internal` | 500 | An unexpected error. `detail` never contains internals; the request ID in the logs links it to the cause |

### Timeouts

Timeouts are **nested**: each inner one is shorter than the one around it, so the inner layer gives up first and the function can still answer with a proper error.

| Layer | Timeout |
| --- | --- |
| Each DynamoDB call (AWS SDK) | About 1–2 seconds, with few retries. The SDK's defaults are much longer and must be overridden |
| Notifying open pages | [Push time limit](02-requirements.md#limits) (1 s), pushes sent in parallel |
| `capture` function | [Capture function timeout](02-requirements.md#limits) (5 s) |
| Sender | GitHub: 10 seconds. Stripe doesn't publish its timeout ([sender behaviour](#sender-behaviour)) |
| API Gateway integration | 30 seconds (platform maximum) |

If a storage call times out, `capture` replies `503` (`/problems/unavailable`), so the sender can retry. Only a hang beyond the function timeout produces the platform's own error.

**Errors produced by the platform**, before any function runs, have AWS's own plain body, not Problem Details: throttling by API Gateway (`429`), requests over the platform limits (`413` or similar), and function timeouts (`503`). The page treats any non-Problem error by its status code alone.

## Flows: reads, failures, retries

The first capture and first visit are in [03](03-architecture.md#flows). This section covers the other paths: returning to a bin, reconnecting, what each failure leaves behind, and retries.

### Sender behaviour

From the senders' documentation, checked on 2026-11-18:

| | GitHub | Stripe |
| --- | --- | --- |
| Retries a failed delivery on its own | No. It is redelivered by hand, from the webhook settings or the API ([docs](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries)) | Yes: for up to 3 days with exponential back-off in live mode, and three times over a few hours in a sandbox ([docs](https://docs.stripe.com/webhooks#automatic-retries)) |
| Delivery identifier | The `X-GitHub-Delivery` header. A redelivery keeps the original value ([docs](https://docs.github.com/en/webhooks/using-webhooks/best-practices-for-using-webhooks)) | The event's `id`, in the JSON body. It is the same on every retry. Each attempt gets a new `Stripe-Signature` ([docs](https://docs.stripe.com/webhooks#handle-duplicate-events)) |
| Reply timeout | 10 seconds | Not published |

Both senders keep their identifier across retries, so [FR-34](02-requirements.md#inspector--v01) works for both. Stripe's identifier is in the body, so `capture` reads it only when a `Stripe-Signature` header is present and the body is JSON with a string `id`. Otherwise (for example, a truncated body) the request gets no label.

### Returning to a bin

```mermaid
sequenceDiagram
  autonumber
  participant B as Page
  participant A as HTTP API + λ api
  participant D as DynamoDB

  Note over B: Bin ID and view token found in localStorage
  B->>A: GET /bins/{binId} (view token)
  A->>D: get the bin record (AP-12)
  alt missing, expired or wrong token
    A-->>B: 404 not-found
    Note over B: Forget the token, create a new bin, say the old one expired (FR-4)
  end
  A->>D: restart the idle timer, only if the bin exists (AP-22)
  A-->>B: the bin: deadlines, request count
  B->>A: GET /bins/{binId}/requests (view token)
  A->>D: AP-12, then all request summaries, newest first (AP-13)
  A-->>B: the whole bin, in one page (limit=100)
  Note over B: The page holds the whole bin, sorts and filters it locally, and shows 50 at a time (FR-12)
  B->>A: GET /bins/{binId}/requests/{requestId}
  A->>D: AP-12, then get the request (AP-17)
  alt deleted, evicted or expired in the meantime
    A-->>B: 404 not-found
  end
  A-->>B: the full request, body as base64
```

Then the page gets a ticket and connects, as in [03](03-architecture.md#opening-a-bin-as-a-guest).

- **Every call repeats AP-12**, which is one read of the bin record. There's no session: the view token is checked on each call (stateless).
- **Hiding expired requests is a safety net.** A request expires at the bin's maximum lifetime ([rules](#rules)), so while a bin passes AP-12 its requests are still live.
- **A Query reads at most 1 MB per call.** Its cost counts whole items, including attributes it doesn't return ([DynamoDB docs](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Query.Other.html#Query.CapacityUnits)). See [open item 1](#open-items).

### Reconnecting

A WebSocket connection is closed after 2 hours, or after 10 minutes with no traffic ([API Gateway quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-execution-service-websocket-limits-table.html)). It also drops when the network changes or a laptop sleeps. The page reconnects after any close.

**No keep-alive** (revised in Phase 7): the page doesn't ping to stay under the idle limit, so a quiet page reconnects about every 10 minutes. This keeps the WebSocket API to one route and the page to one code path, which is exercised constantly. The cost is capacity: each reconnect needs a ticket, and tickets are shared across all visitors at 0.5 per second ([page API throttle](02-requirements.md#limits)), so about 0.5 × 600 s = **300 quiet pages** can stay connected at once. Past that, some reconnects are refused (`429`) and retried with back-off, and those pages see new requests late. If that limit is reached, add a keep-alive: a `$default` route answered by API Gateway itself (a `MOCK` integration) and a ping from the page every few minutes.

```mermaid
sequenceDiagram
  autonumber
  participant B as Page
  participant A as HTTP API + λ api
  participant W as WebSocket API + λ push
  participant D as DynamoDB

  W--xB: connection closed (2 h limit, idle, network)
  Note over B: Wait before retrying, longer after each failed attempt
  B->>A: POST /bins/{binId}/tickets (view token)
  A->>D: AP-12, store a ticket (AP-23)
  alt 404
    Note over B: The bin expired: handled as when returning to a bin
  end
  A-->>B: ticket
  B->>W: connect with the ticket
  W->>D: consume the ticket, store the connection (AP-24, AP-25)
  W-->>B: connected
  B->>A: GET /bins/{binId}/requests?limit=100
  A->>D: AP-12, then all request summaries (AP-13)
  A-->>B: the whole bin, in one page
  Note over B: Replace the list with this one, keeping read marks. Requests pushed meanwhile are merged by request ID
```

- **The page connects first, then re-lists.** If it listed first, a request captured between the list and the connection would be missed by both.
- **The page re-lists the whole bin**, instead of asking for requests newer than the newest it holds ([ADR-0016](adr/0016-relist-on-reconnect.md)). A bin holds at most the guest request cap, and summaries are small, so this is one call. It also drops requests that were evicted or deleted elsewhere while the page was disconnected.
- **Waits grow after each failed attempt, with a random part (back-off with jitter).** This way, many pages that lost their connection at the same moment don't all reconnect at the same instant.

### Capture failures

```mermaid
sequenceDiagram
  autonumber
  participant S as Sender
  participant C as HTTP API + λ capture
  participant D as DynamoDB

  S->>C: delivery
  C->>D: find the bin, check the counters
  alt storage error or timeout
    C-->>S: 503 unavailable (nothing stored)
  end
  C->>D: store the request, only if the key is new
  alt storage error or timeout
    C-->>S: 503 unavailable (nothing stored)
  end
  C->>D: update the bin, evict, read connections, push
  Note over C,D: From here on, errors are logged, not returned
  C-->>S: 200
  Note over S: After a 503, Stripe retries by itself. GitHub shows a failed delivery until it is redelivered by hand
```

`200` means the request is stored ([ADR-0005](adr/0005-capture-path.md)), so everything after the store succeeds or fails without changing the reply. What each failure leaves behind:

| Step that fails | Reply | Left behind |
| --- | --- | --- |
| Finding the bin, counters | `503` | Nothing stored. A counter may already have counted the attempt, so the bin is refused slightly early |
| Storing the request | `503` | Nothing visible stored. A detail written before the failure is invisible and removed by TTL. An SDK retry can't store it twice |
| Updating the bin record | `200` | `requestCount` is one low, and this capture didn't restart the idle timer |
| Eviction | `200` | The bin is briefly over the cap. The next capture evicts |
| Reading connections, pushing | `200` | Open pages miss this request until they reconnect or reload |
| The function hangs past its timeout after storing | Platform error | The request is stored, but the sender sees a failure and may retry. The retry is stored too, labelled "retry of" |

- **A storage error is `503`, never `404`.** `404` tells the sender the URL is dead. `503` says "try again", and stores nothing just the same.
- **The last row is at-least-once delivery.** The sender and Hookbox can disagree about whether a delivery worked. Hookbox prefers keeping a duplicate to losing a request, and FR-34 labels the duplicate.

### Creating a bin when the reply is lost

```mermaid
sequenceDiagram
  autonumber
  participant B as Page
  participant A as HTTP API + λ api
  participant D as DynamoDB

  Note over B: Generate idempotency key K, kept in localStorage until a reply arrives
  B->>A: POST /bins, Idempotency-Key K
  A->>D: get idempotency record K: none
  A->>D: per-IP counter, if under the limit (AP-11)
  A->>D: transaction: bin record, token pointer, idempotency record (AP-10)
  A--xB: reply lost
  B->>A: POST /bins, the same Idempotency-Key K
  A->>D: get idempotency record K: found, not expired
  A-->>B: the original reply: same bin, same view token
  Note over A,D: No second bin, and the IP counter isn't used again
```

**Two attempts with the same key at the same time** both find no record. One transaction succeeds; the other fails its "only if it doesn't exist" condition, reads the record the first one wrote, and returns that. The IP counter counts both, which is harmless.

### A sender retries

```mermaid
sequenceDiagram
  autonumber
  participant S as Sender
  participant C as HTTP API + λ capture
  participant D as DynamoDB table
  participant G as byDelivery index

  S->>C: delivery X (X-GitHub-Delivery, or Stripe's event id)
  C->>G: find bin ID + X: no match
  C->>D: store request A, deliveryKey = bin ID + X
  D-)G: index updated a moment later
  C-->>S: 200, or the reply is lost
  Note over S: Later: redelivered by hand (GitHub, Stripe), or retried after a failed reply (Stripe)
  S->>C: delivery X again
  C->>G: find bin ID + X: request A
  C->>D: store request B, retryOf = A, the same deliveryKey
  C-->>S: 200
  Note over S,G: The page shows B as "retry of" A, with a link
```

- **Several matches:** `retryOf` is the oldest one (the smallest request ID), which is the original delivery.
- **No label:**
  - **A retry within a moment of the original** may get no label, because the index lags ([index](#index)).
  - **A retry after a `503` that came before the store** has nothing earlier to match.
  - **A retry of a request that was deleted or evicted** has nothing to match either.

  In all three cases the retry is still stored, as an ordinary request.

### Decided while drawing these flows

1. ~~**Listing reads every request in full.**~~ **Decided:** each request is split into a summary item and a detail item ([items](#items)). Before the split, a full bin of 256 KB bodies would have taken about 25 Query calls and 25 MB of reads just to show its list, far beyond [NFR-3](02-requirements.md#non-functional-requirements). Rejected alternatives: accepting the slow lists, moving bodies to S3 (a new service and new permissions), and an index of summary fields only (indexes can't be read strongly).
2. ~~**A gap fill by "newer than" can miss a request.**~~ **Decided:** the page re-lists the whole bin on reconnect ([ADR-0016](adr/0016-relist-on-reconnect.md)). A request ID takes its time when the capture starts, but captures finish in any order, so a request with an earlier ID can be stored after one with a later ID and be skipped by "newer than".
