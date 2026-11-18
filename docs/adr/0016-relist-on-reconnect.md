# ADR-0016: Re-list the whole bin on reconnect

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amends:** [ADR-0006](0006-push-websocket-tickets.md)

## Context

Push is a hint and the database is the truth ([ADR-0006](0006-push-websocket-tickets.md), point 5). Pushes sent while a page is disconnected are lost, so on every reconnect the page must catch up. ADR-0006 says it fetches "any requests newer than the last one it has".

Drawing the reconnect flow in Phase 4 showed that this can miss a request:

- A request ID is a ULID. It takes its time when the capture starts.
- Captures run concurrently and finish in any order. A capture can take up to the [capture function timeout](../02-requirements.md#limits).
- So a request with an earlier ID can be stored after one with a later ID. If the page's connection drops between the two pushes, "newer than the newest held" skips the earlier one, and it stays missing until a reload.

Listing has also become cheap: each request's list data is a small summary item, separate from its body ([04 key design](../04-detailed-design.md#items)), and a bin holds at most the guest request cap.

## Decision drivers

- **NFR-2:** captured requests appear on the open page.
- **D6 / FR-14:** what the page shows matches what is stored.
- Few moving parts.

## Options considered

1. **Newer than, with an overlap:** ask for requests from some seconds before the newest held, and merge by request ID. The overlap must cover the longest capture plus clock skew. If it's set too small, requests are missed without anyone noticing.
2. **Re-list the whole bin** on every reconnect, and merge it with what the page holds.

## Decision

**Option 2.** After every reconnect, the page lists all of the bin's request summaries in one call and replaces its list with the result. It keeps its read/unread marks, and merges requests that were pushed in the meantime by request ID. The page connects first and lists second, so nothing captured in between is missed.

The "newer than" listing (`after` parameter, AP-15) is withdrawn.

## Consequences

- **Good:** no missed requests, and no overlap value to choose.
- **Good:** removals are picked up too. Requests evicted by the cap or deleted in another tab disappear from the page.
- **Good:** one fewer API parameter and access pattern.
- **Bad:** each reconnect reads the whole bin's summaries instead of only the new ones. That's at most one Query of small items.

## Reversal trigger

If the request cap per bin grows enough that a full listing no longer fits comfortably in one call: go back to an incremental catch-up, with an overlap that covers the capture function timeout.
