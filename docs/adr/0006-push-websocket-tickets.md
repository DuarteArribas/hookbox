# ADR-0006: Push over API Gateway WebSockets, authenticated with short-lived tickets

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

New requests must appear on an open bin page within the freshness target ([NFR-2](../02-requirements.md#non-functional-requirements)) without a reload. All compute is Lambda ([ADR-0002](0002-serverless-architecture.md)), which can't hold long-lived connections, and the capture function notifies open pages inline ([ADR-0005](0005-capture-path.md)).

Only someone allowed to view a bin may receive its requests ([NFR-7](../02-requirements.md#non-functional-requirements)). Browsers can't set custom headers when opening a WebSocket, so the usual way of sending a credential (an `Authorization` header) isn't available.

## Decision drivers

- **D1:** push within the freshness target.
- **D7:** nobody can watch someone else's bin.
- **D4:** running cost close to zero.
- Secrets must not end up in places that store them long-term, such as access logs (in the spirit of [NFR-9](../02-requirements.md#non-functional-requirements)).

## Options considered

**Connection holder:**

1. **API Gateway WebSocket API:** AWS holds the connections, and Lambdas handle connect and disconnect.
2. **AppSync** (GraphQL subscriptions).
3. **IoT Core** (MQTT over WebSockets).
4. Our own always-on WebSocket/SSE server: rejected by [ADR-0002](0002-serverless-architecture.md).

**Authenticating the connection:**

1. **View token in the connection URL:** simplest, but URLs are recorded in logs and monitoring, so the real secret would be copied into long-lived storage.
2. **Authentication in the first message:** the secret never appears in a URL, but the connection is open and billed before the caller is known, and unauthenticated connections must be dropped by extra logic.
3. **Short-lived, single-use ticket:** the page first requests a ticket over the normal HTTPS API (where the view token travels in a header), then connects with the ticket in the URL.
4. **Cookie sent automatically on connect:** requires the page and the WebSocket endpoint on the same site, which isn't the case without a custom domain.

## Decision

**API Gateway WebSocket API, authenticated with short-lived tickets (option 3).**

1. The page requests a ticket from the HTTPS API, presenting its view token in a header.
2. The API stores a random ticket (at least 128 bits) in DynamoDB. It's valid for a few seconds and **can be used once**.
3. The page connects with the ticket in the URL. The connect handler checks it, deletes it, and stores `connection ID → bin` with a TTL matching the maximum connection duration. An invalid or expired ticket refuses the connection before it opens.
4. The capture function pushes a **summary** of each new request to the bin's connections. The page fetches full details through the API.
5. **Push is a hint, the database is the truth.** Connections end (maximum duration, idle timeout, network changes) and pushes sent meanwhile are lost. On every reconnect, the page fetches any requests newer than the last one it has, then continues live.

## Consequences

- **Good:** no always-on server. Connections are refused before they open unless the caller proves access. A ticket that leaks into a log is useless seconds later.
- **Good:** dead connection records clean themselves up through TTL.
- **Bad:** one extra API call per connection, and a ticket store to maintain.
- **Bad:** the page needs reconnect and gap-filling logic.

## Reversal trigger

If Hookbox gets a custom domain with the page and WebSocket endpoint on the same site, cookie-based authentication (option 4) may become simpler.
