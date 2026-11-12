# 01: Vision

> **Phase:** 1, Discovery · **Status:** Approved, revised during Phase 2 (guest mode, release plan, retention) · **Last updated:** 2026-11-11

## Problem

When a developer integrates a service that sends **webhooks** (Stripe, GitHub, Alertmanager…), they first need to know **exactly what that service sends**: which HTTP method, which headers, what the body looks like, and how it is signed. Documentation is often incomplete. Also, the developer's own machine usually isn't reachable from the internet, so the sender can't reach a local server.

## Solution in one sentence

Hookbox gives a developer **private capture URLs ("bins")** that record every HTTP request sent to them and show each one in full on a dashboard, so the developer can understand a webhook before writing the code that handles it.

**What Hookbox is not:** Hookbox **records** requests. It does **not handle** them. Handling (marking an order paid, starting a deploy…) belongs in the developer's own application.

## Target user

**Primary:** an individual developer building or debugging a webhook integration, including the project owner.

There are no teams and no shared bins. Each user only ever sees their own bins.

## How it's used

1. The developer opens Hookbox and immediately gets a capture URL. No account is needed. With an account, they can keep several named bins.
2. They paste the capture URL into the sending service (for example GitHub → Settings → Webhooks).
3. The service sends a request. Hookbox stores it and replies right away.
4. The new request appears on the page **within about a second**, without a manual refresh. The developer inspects it: a readable title, method, sender, time, headers and a formatted body.
5. They copy it as a `curl` command to replay it against their local app, write their real handler, and finally point the service at their real app.

## Goals

### Product goals

- Capture **any** HTTP request (any method, any sub-path) sent to a bin's capture URL, completely and accurately.
- Show captured requests clearly and quickly, with new ones appearing automatically.
- Keep each user's data private to that user.
- Be cheap and safe to run on the public internet.

### Engineering goals

- **Everything as code:** all infrastructure is defined in Terraform. Nothing is created by hand.
- **Automated delivery:** every change is tested in CI and deployed by CD, with no long-lived cloud credentials.
- **Documented decisions:** every significant design choice is recorded as an ADR, with its trade-offs.
- **Operable:** monitoring, alerting and a runbook exist before the system is considered done.

## Non-goals

- **Handling or acting on webhooks** on the user's behalf.
- **Forwarding or replaying** captured requests to other URLs. It creates SSRF risk and was rejected.
- **Teams, sharing, or public bins.**
- **Long-term storage** of captured requests, beyond a small number of pinned requests per account.
- **Full-text search** inside request bodies. Filtering by structured fields (method, sender, time) is in scope.
- Custom domains, billing, or paid plans.

## Scope by release

| Release | Features |
| --- | --- |
| **v0.1 (MVP): guest mode** | One temporary bin per visitor, no account · capture any request · live inbox (new requests appear within ~1 s, marked unread) · request inspector (readable titles, badges, formatted body, header table) · filtering and sorting · copy as `curl` · delete requests · dark mode |
| **v0.2: accounts** | Sign up / sign in · up to 5 named bins with metadata · per-bin retention · pinned requests · storage quota |
| **v0.3: power tools** | Signature verification (HMAC) · custom responses to test sender retries |
| **Out of scope** | See Non-goals |

## Product rules decided so far

| Rule | Decision | Why |
| --- | --- | --- |
| Accounts | **Optional.** Guests get one temporary bin without signing up. An account unlocks named bins and longer retention. On sign-up, the guest bin becomes the account's first bin, so its URL keeps working | Forced sign-up makes people give up before trying the product |
| Capture URL access | Public, with no sign-in, protected by being unguessable (a capability URL) | Senders like GitHub can't log in |
| Guest bin lifetime | Kept by the visitor's browser across page refreshes. Expires after a period of **inactivity**, and in any case after a **maximum lifetime**. Both deadlines are shown on the page. A "New URL" button replaces it on demand | Refreshing must not break a URL a sender still points at, while unused bins clean themselves up |
| Account bin lifetime | Kept until the user deletes it. Deleting a bin is permanent (hard delete, after confirmation) and also deletes its requests | Silently deleting a bin a sender still points at would break the user's setup |
| Captured request lifetime | Guests: deleted when the guest bin expires. Accounts: per-bin retention setting. When the account's storage quota is full, the **oldest unpinned** requests are removed first | Bounded cost and privacy risk, without losing the newest requests |
| Bins per account | A small fixed maximum (see [limits](02-requirements.md#limits)) | Limits abuse and cost |

## Success criteria

- A first-time visitor can copy a capture URL, send it a request with `curl`, and see that request on the page **within about 1 second**, without refreshing and without creating an account.
- Captured requests match what was sent: method, path, query, headers and body, all intact.
- Nobody can see another person's bins or requests.
- The AWS bill stays **close to $0/month** at personal-use levels.
- The whole system can be created and destroyed from code (Terraform), and deployed only through CI.

## Constraints

- **Cost:** about $0/month.
- **Team:** one developer.
- **Platform:** AWS, with infrastructure in Terraform and CI/CD in GitHub Actions.

## Open questions (deferred)

| Question | Decided in |
| --- | --- |
| How new requests are pushed to the page within ~1 s (SSE or WebSockets; polling is too slow for this target) | Phase 3 |
| How a guest's bin is remembered by the browser (cookie vs localStorage) | Phase 3 |
| How sign-in state is kept (sessions vs JWT tokens), for v0.2 | Phase 3 |
| How duplicate bin creation on retry is prevented (idempotency key vs client-chosen ID with `PUT`) | Phase 4 |
| Exact limits: most are set in [02-requirements.md](02-requirements.md#limits). The global capture ceiling is sized in Phase 5, and account limits just before v0.2 | Phase 5, before v0.2 |
