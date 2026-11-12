# ADR-0007: Expiry with per-item TTL and read-time filtering

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Data in Hookbox expires: guest bins after inactivity or at their maximum lifetime ([FR-4](../02-requirements.md#guest-bin--v01)), account requests after their bin's retention ([FR-30](../02-requirements.md#accounts--v02)), plus internal items such as push connections, connection tickets and rate counters. Expired data must never be shown ([FR-14](../02-requirements.md#inbox--v01)).

DynamoDB ([ADR-0004](0004-dynamodb.md)) has no cascading deletes: a bin and its requests are separate items. Its TTL feature deletes an item in the background some time after a timestamp attribute passes, but not at a precise moment. A guest bin's expiry moves forward with every activity, while its requests are separate items.

## Decision drivers

- **D6:** expired data is never shown, even before it's physically deleted.
- **D4:** running cost close to zero.
- Privacy: captured data shouldn't be kept longer than necessary.

## Options considered

For requests in a guest bin that expires:

1. **Hide now, delete later:** each request's TTL is set to the latest moment its bin can expire. Once the bin expires, its requests are unreachable, and DynamoDB deletes them later.
2. **Clean up on bin deletion:** the bin's TTL deletion appears in the table's change stream, and a cleanup function deletes the bin's requests.
3. **Move request TTLs with the bin:** every activity rewrites the TTL of all the bin's requests.

## Decision

**Option 1, with these rules:**

- **Every read filters on expiry.** Reads ignore items whose expiry has passed, and requests are only reachable through a valid bin. TTL is used for *removing* data, never for *hiding* it.
- **Bin expiry** is the earlier of "last activity + guest idle timeout" and "creation + guest maximum lifetime" ([limits](../02-requirements.md#limits)). It's refreshed on each activity.
- **Guest requests** get a TTL of the bin's creation + guest maximum lifetime, the latest moment their bin can exist.
- **Account requests** get a TTL of capture time + the bin's retention at capture time. A retention change applies to requests captured after it.
- **Internal items** (connections, tickets, counters) carry a TTL matching their own lifetime.
- **Explicit deletions are immediate.** Replacing a guest bin (FR-3), deleting requests (FR-13), deleting a bin (FR-28) or an account (FR-26) delete the items right away rather than waiting for TTL.

Option 2 removes data sooner, but adds a change stream and another function. Option 3 multiplies writes on every capture.

## Consequences

- **Good:** no scheduled jobs and no extra functions. TTL deletion is free.
- **Bad:** requests of a guest bin that expired early stay **physically stored, but unreachable**, until the guest maximum lifetime. The exposure is bounded by that limit.
- **Bad:** changing a bin's retention doesn't change existing requests' expiry.

## Reversal trigger

If Hookbox starts handling more sensitive data, or a stricter privacy requirement appears: switch to option 2, so expired data is removed soon after its bin expires.
