# ADR-0015: Guest-only: no user accounts

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amends:** [ADR-0004](0004-dynamodb.md), [ADR-0005](0005-capture-path.md), [ADR-0007](0007-expiry-ttl.md), [ADR-0009](0009-view-token-storage.md)

## Context

The release plan had accounts in v0.2: sign-up and sign-in, email verification, several named bins per user, per-bin retention, pinned requests, a storage quota, and adopting the guest bin on sign-up ([FR-23 to FR-30, FR-33](../02-requirements.md#accounts--v02)). The authentication approach was still undecided ([03 open questions](../03-architecture.md#open-questions)).

Hookbox's core flow (open the page, get a URL, watch requests arrive) needs no sign-in, and that flow is what v0.1 delivers. Accounts would add a large surface for a debugging tool: an authentication service or our own implementation, email delivery, quota accounting across bins, pin budgets, and cascading deletes.

## Decision drivers

- Few moving parts: every feature must earn its complexity.
- **D7:** nobody can see another person's bins or requests.
- **D4:** running cost close to zero.
- A sender configured with a capture URL should keep working for as long as it's reasonably needed.

## Options considered

1. **Keep accounts in v0.2**, with a managed authentication service or our own.
2. **Drop accounts.** Every bin is a temporary guest bin.
3. **Longer-lived bins without accounts** (no sign-in, but a longer or no maximum lifetime). Rejected: the guest maximum lifetime is what bounds storage abuse ([capacity estimate](../02-requirements.md#capacity-estimate-back-of-the-envelope)).

## Decision

**Option 2. Hookbox has no user accounts.**

- Every bin is a guest bin with the idle timeout and maximum lifetime in the [limits](../02-requirements.md#limits).
- **The bin is the top-level item.** It holds its own view token. There is no user entity: guests were only stored as users so that sign-up could upgrade them in place.
- FR-23 to FR-30 and FR-33 are withdrawn. The power tools (FR-31, FR-32) move from v0.3 to v0.2.

**Parts of earlier decisions that no longer apply:**

| ADR | No longer applies |
| --- | --- |
| [0004](0004-dynamodb.md) | Storing account users, the "bins of a user" query, and quota accounting |
| [0005](0005-capture-path.md) | Step 5's account quota. Eviction enforces the guest request cap only |
| [0007](0007-expiry-ttl.md) | The account request TTL rule, and deleting bins (FR-28) or accounts (FR-26). Every request follows the guest rule |
| [0009](0009-view-token-storage.md) | The reversal trigger about account sessions |

## Consequences

- **Good:** a much smaller system: no authentication, no email delivery, no quota or pin logic, fewer data entities and access patterns.
- **Good:** nothing personal is stored. There are no emails or passwords to protect or leak.
- **Bad:** every capture URL is temporary. A sender configured more than a few days ago may point at an expired bin and must be given a new URL.
- **Bad:** a bin can't follow its owner to another browser or device.

## Reversal trigger

If expiring URLs become a real obstacle (senders often need reconfiguring, or bins must outlive the maximum lifetime): reconsider accounts, or another way to keep a bin, in a new ADR.
