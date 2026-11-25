# 02: Requirements

> **Phase:** 2, Requirements · **Status:** Approved, revised during Phase 3 (FR-4, FR-30, FR-34, NFR-17) and Phase 4 (accounts withdrawn, FR-6, FR-7, FR-12, FR-16, FR-34) and Phase 5 (FR-35, NFR-17, limits, open question 6) and Phase 7 (NFR-1, limits, FR-22, NFR-15, FR-20) · **Last updated:** 2026-11-24
> Builds on [01-vision.md](01-vision.md).

## Conventions

- **FR-n** is a functional requirement: what the system does. **NFR-n** is a non-functional requirement: how well it does it.
- Most FRs are user stories with acceptance criteria, written as *Given / When / Then*.
- **Release** says when a requirement ships: `v0.1` (guest mode) or `v0.2` (power tools).
- IDs never change and are never reused. A dropped requirement is marked **Withdrawn**, not deleted.
- Every number carries a **source tag**:

| Tag | Meaning |
| --- | --- |
| `decided` | Agreed product decision |
| `constraint` | Imposed from outside (budget, platform) |
| `measured` | Observed in real traffic |
| `estimate` | Reasoned proposal, to be confirmed or revised before it is final |
| `TBD` | Deliberately decided later, just before the release that needs it |

## Terms used here

| Term | Meaning |
| --- | --- |
| **Visitor** | Anyone using Hookbox. There are no accounts, so every visitor is a guest |
| **Bin** | An inbox with one capture URL. A visitor has exactly one bin, also called the **guest bin** |
| **Capture URL** | The public, unguessable URL a sender calls: `https://<host>/h/<capture-token>/<optional/sub/path>` |
| **Capture token** | The random part of the capture URL. It only allows *sending* requests into the bin |
| **View token** | A separate secret, held by the visitor's browser, that allows *reading* the bin. Never part of the capture URL |
| **Captured request** | One stored copy of an HTTP request received on a capture URL |
| **Sender** | Any external system calling a capture URL (GitHub, Stripe, `curl`…) |
| **Activity** | A request arriving at a bin, or its visitor opening the bin's page |

---

## Functional requirements

### Guest bin · v0.1

**FR-1: Get a capture URL on first visit**
*As a visitor, I want a capture URL as soon as I open Hookbox, so that I can start testing without signing up.*

- Given a first visit, when the page loads, then the capture URL and its copy button are the first thing on the page, visible without scrolling on a 1280×720 desktop window and on a 390-pixel-wide phone screen.
- The capture token is random and at least **128 bits** (`decided`).
- The browser receives a separate view token. Knowing the capture URL alone does not allow reading the bin.
- Given the creation request is retried (double click, network retry), then at most one bin is created.

**FR-2: Keep the guest bin across refreshes**
*As a visitor, I want my URL to survive a page refresh, so that a sender I already configured keeps working.*

- Given I refresh in the same browser, then I see the same capture URL and the same requests.
- Given I open Hookbox in another browser or device, then I get a different guest bin.

**FR-3: Replace the guest bin ("New URL")**
*As a visitor, I want to throw away my bin and get a fresh one, so that I can start clean or stop a leaked URL.*

- When I confirm "New URL", then the old capture URL replies `404`, its requests are deleted, and a new capture URL is shown.

**FR-4: Guest bin expiry**

- A guest bin expires once the **guest idle timeout** ([limits](#limits)) passes without activity. Each activity (a request arriving, or the visitor opening the bin's page) restarts the timer. This is an idle timeout (sliding expiration).
- A guest bin also expires when it reaches the **guest maximum lifetime** ([limits](#limits)) after creation, whatever its activity. This is an absolute timeout, so traffic alone can't keep a bin alive forever.
- The page shows both deadlines, for example "expires in 23 h · deleted at the latest on Sun 10:00".
- On expiry, the capture URL replies `404` and all its requests become inaccessible immediately. They're physically deleted no later than the guest maximum lifetime ([limits](#limits)).
- Given my bin expired, when I return, then I get a new bin and a short notice that the old one expired.

**FR-5: Guest limits**

- A guest bin keeps at most the **guest request cap** ([limits](#limits)). When it is full, the oldest request is removed to make room (FIFO eviction).
- A single IP address can create only a limited number of guest bins per hour ([limits](#limits)). Beyond that, creation is refused with `429 Too Many Requests` and a `Retry-After` header.

**FR-35: Visibility notice**
*As a visitor, I want to know who can see what I send, so that I don't expose production secrets by accident.*

- The bin page states that everything sent to the capture URL is visible to anyone who has this bin's view token (this browser), is kept until the bin expires, and that production secrets shouldn't be sent ([TM-9](05-threat-model.md#captured-data)).

### Capture · v0.1

**FR-6: Capture any request**
*As a developer, I want every request sent to my capture URL to be recorded exactly, so that I see what the sender really sends.*

- Accepts any HTTP method, on the capture URL and on any sub-path below it.
- Records: method, full path, query string exactly as sent, all headers, **the raw body bytes exactly as received**, source IP, protocol (HTTP version, HTTPS), time received, body size.
- Headers are recorded as the hosting platform delivers them: names in **lowercase**, and a header sent several times combined into one comma-separated value. Both are equivalent under HTTP's rules ([RFC 9110](https://www.rfc-editor.org/rfc/rfc9110#section-5.3)). *Revised in Phase 4: the platform doesn't pass header case or repeated header lines through.*
- Replies `200 OK` with the body `{"ok": true}`, unless a custom response is configured (FR-31).
- Given an unknown, expired or deleted capture token, then it replies `404` and stores nothing.

**FR-7: Oversized bodies**

- Given a body larger than the **maximum body size** but within the **platform request limits** ([limits](#limits)), then the body is stored up to the maximum body size, the request is marked **truncated**, and the sender still gets `200`.
- Given a request over the platform request limits, then it is rejected by the hosting platform before Hookbox sees it: nothing is stored, and the sender gets the platform's error, not `200`. *Revised in Phase 4: the platform limits were verified and can't be raised.*

**FR-8: Over-limit traffic**

- Given a bin exceeds its rate limit or daily cap (NFR-6), then the request is rejected with `429 Too Many Requests` and a `Retry-After` header, and nothing is stored.

### Inbox · v0.1

**FR-9: Live inbox with unread markers**
*As a developer, I want new requests to appear on their own, so that I see results while I trigger events.*

- Given the bin page is open, when a request is captured, then it appears within the freshness target (NFR-2) without a manual refresh.
- A new request is marked **unread** (distinct background and an unread badge) until it is opened.
- Read/unread state is kept in the browser.

**FR-10: Sort**

- The inbox is newest first by default. It can also sort oldest first or unread first.

**FR-11: Filter**

- The inbox can be filtered by method, sender and time range.
- Full-text search inside bodies is out of scope ([vision](01-vision.md#non-goals)).

**FR-12: Pagination**

- The inbox **shows** 50 requests at a time (`decided`), with more shown on demand. The page loads the whole bin at once (at most the guest request cap), so sorting and filtering work over every request (revised in Phase 4, see [04 access patterns](04-detailed-design.md#not-access-patterns)).

**FR-13: Delete requests**

- I can delete one request, or all requests in a bin while keeping the bin and its URL.
- Deletion is permanent (hard delete). Deleting all requests asks for confirmation.

**FR-14: Expired data is never shown**

- A request or bin past its expiry is never shown or returned, even if its physical deletion happens later.

### Inspector · v0.1

**FR-15: Request titles**
*As a developer, I want each request to have a readable title, so that I can tell requests apart at a glance.*

- Each request gets a default title from **sender detection**. v0.1 detects exactly these senders (`decided`):

  | Sender | Detected by | Default title |
  | --- | --- | --- |
  | GitHub | `X-GitHub-Event` header | `GitHub · <event>`, e.g. `GitHub · push` |
  | Stripe | `Stripe-Signature` header | `Stripe · <type>`, from the body's `type` field when present |
  | Slack | `X-Slack-Signature` header | `Slack` |
  | curl | `User-Agent` starting with `curl/` | `curl` |
  | Anything else | — | `<METHOD> <path>`, e.g. `POST /events` |

- I can rename a request.

**FR-16: Summary line with badges**

- One line shows: method, detected sender, source IP and protocol.
- *Revised in Phase 4:* the approximate country badge (IP geolocation) was dropped. Captures don't pass through a service that adds the country for free, and bundling a geolocation database isn't worth it for v0.1.

**FR-17: Times**

- Times are stored in UTC. Each request shows its received time (ISO 8601) and a relative time ("3 min ago").
- A toggle switches displayed times between UTC and local time. Hovering a timestamp shows both.
- Each request also shows how long Hookbox took to process it. *Delivery time from the sender is not shown: most senders don't include a send time, and clock skew between machines makes it unreliable.*

**FR-18: Body display**
*As a developer, I want the body shown in a readable form, so that I can understand its structure.*

- Content type and size are shown prominently above the body.
- Display depends on `Content-Type`: JSON pretty-printed · form data as a key/value table · XML indented · other text as-is · binary as a **hex dump** (offset, hex bytes and printable characters).
- A hex dump shows the first few KB first, with the rest on demand.
- Truncated bodies (FR-7) are clearly marked.
- The body can be copied. Binary bodies are copied as base64.

**FR-19: Header table**

- Headers are shown as a table. Known sender-specific headers (for example `X-GitHub-Event`, `X-GitHub-Delivery`, `Stripe-Signature`) are highlighted above the full list.

**FR-34: Mark sender retries**
*As a developer, I want to see when a sender retried a delivery, so that I can debug retry behaviour.*

- A sender's retry is a new delivery, so it is **recorded as a separate request** (`decided`).
- Given the sender includes a delivery identifier that matches an earlier request in the same bin, then the new request is marked "retry of" that request, with a link to it. v0.1 uses GitHub's `X-GitHub-Delivery` header and Stripe's event `id`. Both stay the same on every retry ([sender behaviour](04-detailed-design.md#sender-behaviour), confirmed in Phase 4).
- Duplicates created inside Hookbox itself (the same incoming request stored twice) must never appear.

**FR-20: Copy as curl**
*As a developer, I want to copy a request as a `curl` command, so that I can replay it against my own app.*

- The command reproduces the method, path, query, headers and body. `Host` and connection-specific (hop-by-hop) headers are left out.
- The command is for POSIX shells (bash, zsh). Every captured value in it is quoted, so pasting it can never run captured content as a command ([TM-23](05-threat-model.md#captured-data)). *Added in Phase 7.* Headers added by the platform on the way in (`X-Forwarded-*`, `X-Amzn-Trace-Id`) are left out too.

**FR-21: Click to copy**

- The capture URL, body, individual header values and the `curl` command can each be copied with one click.

**FR-22: Terminal theme**

- The page uses a single dark theme in a terminal style: monospace text on a dark background. There is no light theme. *Revised in Phase 7: originally a light/dark theme following the system preference, with a manual toggle.*

<a id="accounts--v02"></a>

### Accounts · withdrawn

> Accounts were planned for v0.2 and were **withdrawn** on 2026-11-12 ([ADR-0015](adr/0015-guest-only-no-accounts.md)). The IDs stay reserved and are never reused.

| ID | Was | Status |
| --- | --- | --- |
| FR-23 | Sign up | Withdrawn |
| FR-24 | Sign in and sign out | Withdrawn |
| FR-25 | Reset password | Withdrawn |
| FR-26 | Delete account | Withdrawn |
| FR-27 | Manage bins | Withdrawn |
| FR-28 | Delete a bin | Withdrawn |
| FR-29 | Rotate a capture URL | Withdrawn. Replacing a guest bin's URL is covered by FR-3 |
| FR-30 | Retention, pins and quota | Withdrawn |
| FR-33 | Keep the guest bin on sign-up | Withdrawn |

### Power tools · v0.2

**FR-31: Custom response**
*As a developer, I want to choose the status code, headers and body a bin replies with, so that I can test how a sender handles failures and retries.*

**FR-32: Signature verification**
*As a developer, I want to check a captured request's signature, so that I know how to verify it in my own code.*

- I paste the signing secret, and Hookbox shows whether the signature is valid.
- The check runs **in the browser**. The secret is never sent to or stored by Hookbox.
- Supports at least GitHub (`X-Hub-Signature-256`) and Stripe (`Stripe-Signature`).

---

## Non-functional requirements

| ID | Category | Requirement | Source |
| --- | --- | --- | --- |
| **NFR-1** | Performance | Capture endpoint, measured on the server: **warm p95 < 300 ms**. Cold starts take about 2.5 s at p95 and are accepted ([ADR-0019](adr/0019-accept-cold-starts.md)); at low traffic, most captures are cold. *Restated in Phase 7 from the M3-12 measurements: warm p95 162 ms, cold p95 2,473 ms* | `decided` |
| **NFR-2** | Freshness | A captured request appears on an open bin page **within 1 s (p95)**. This requires the server to push updates to the browser. *Measured in M6-5 (`web/scripts/measure-freshness.mjs`, 50 sends, from sending the webhook to the push arriving): p50 381 ms, p95 859 ms, with the one push that never arrived counted as late. A missed push reaches the page at its next re-list* | `decided` |
| **NFR-3** | Performance | Loading the inbox: **p95 < 500 ms** | `decided` |
| **NFR-4** | Availability | Capture endpoint: **99.5%** successful responses per calendar month (error budget ≈ 3.6 h). The web page: best effort | `decided` |
| **NFR-5** | Durability | If Hookbox replies `200` to a capture, that request **will** appear. No silent loss | `decided` |
| **NFR-6** | Limits | See the [limits table](#limits) | — |
| **NFR-7** | Isolation | Nobody can read or change a bin without its view token. A bin the caller can't access replies `404`, not `403`, so its existence isn't revealed | `decided` |
| **NFR-8** | Transport and storage | HTTPS only. All stored data encrypted at rest | `decided` |
| **NFR-9** | Privacy | Captured headers and bodies are **never written to application logs** | `decided` |
| **NFR-10** | Abuse | Every public endpoint is rate-limited. A global ceiling on capture traffic protects the budget, even against many bins or IPs at once | `decided` |
| **NFR-11** | Cost | **≤ $1/month** at the expected load. A billing alert fires if the forecast exceeds it | `constraint` |
| **NFR-12** | Observability | Errors, latency and throttling are measured per endpoint. An alert reaches the operator **within 5 minutes** when errors spike | `decided` |
| **NFR-13** | Operability | The whole system is created and destroyed from Terraform. Production changes go only through the CI/CD pipeline | `decided` |
| **NFR-14** | Compatibility | Current Chrome, Firefox and Safari on desktop. On a 390-pixel-wide phone screen, every v0.1 feature works without horizontal scrolling | `decided` |
| **NFR-15** | Accessibility | Every action works with the keyboard. Text contrast meets WCAG AA in its theme | `decided` |
| **NFR-16** | Usability | Essentials first (progressive disclosure): the inspector shows title, summary line and the start of the body without scrolling, at the screen sizes in FR-1. Full headers and tools are one click away | `decided` |
| **NFR-17** | Security: content | Captured content (bodies, headers, paths) is always displayed as **text**, never interpreted as HTML or script. The page sends a strict Content-Security-Policy that only allows its own scripts and forbids other sites from framing the page ([TM-7](05-threat-model.md#tokens-and-access)) | `decided` |

### Limits

This table is the single home for every limit. Requirements refer to limits by name.

| Limit | Value | Source |
| --- | --- | --- |
| Maximum body size | 256 KB (truncated beyond, FR-7) | `decided` |
| Platform request limits | A request reaches Hookbox only if its request line and headers total at most 10,240 bytes, the whole request is at most 10 MB ([API Gateway HTTP API quotas](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html)), and the event passed to the function is at most 6 MB ([Lambda quotas](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html)). Binary bodies are passed base64-encoded, which adds about a third, so the practical body ceiling is about 6 MB for text and 4.5 MB for binary | `constraint` |
| Rate limit per bin | 10 req/s sustained, bursts of 50 | `decided` |
| Captures per bin per day | 1,000 | `decided` |
| Global capture ceiling | 10 req/s, bursts of 50, across all bins together: one honest bin's burst fits ([TM-13](05-threat-model.md#volume-and-cost)) | `decided` |
| Spend fuse | About **$1 of database writes in any hour, or $2 in any 24 hours** (about 1.6 and 3.2 million write units). Past either, every public route is shut until the operator resets it ([ADR-0017](adr/0017-spend-fuse.md)) | `decided` |
| Page API throttle | One shared rate per page route, for all visitors together: reads 5 req/s (bursts of 20), bin creation 1 req/s (bursts of 5), push tickets 0.5 req/s (bursts of 5), renames and deletes 2 req/s (bursts of 5) ([TM-14, TM-15](05-threat-model.md#volume-and-cost)) | `decided` |
| Maximum title length | 128 characters, for renamed and detected titles. Longer detected titles are cut. The page shortens titles that don't fit on screen | `decided` |
| Push time limit | 1 second per capture for notifying open pages ([NFR-2](#non-functional-requirements)). A push cut off by it reaches the page on its next reconnect | `decided` |
| Capture function timeout | 5 seconds, below common senders' reply timeouts | `decided` |
| Guest request cap | 100 requests per guest bin, oldest removed first | `decided` |
| Guest bins created per IP | 10 per hour | `decided` |
| Push ticket lifetime | 20 seconds, single use ([ADR-0006](adr/0006-push-websocket-tickets.md)) | `decided` |
| Push fan-out | A capture is pushed to at most the **10 newest** connections of its bin. Bounds the messages one capture costs ([TM-24](05-threat-model.md#volume-and-cost)) | `decided` |
| Live connection throttle | New connections (`$connect`): 0.5 per second, bursts of 5, the same as push tickets. With no keep-alive, about 300 quiet pages can stay connected at once ([04 reconnecting](04-detailed-design.md#reconnecting)). Pushes to open pages: 100 per second, bursts of 500, the global capture ceiling × the push fan-out. API Gateway counts pushes against the WebSocket stage's default throttle (`measured` in M6-5) | `decided` |
| Bin creation retry window | 5 minutes: a retry with the same `Idempotency-Key` gets the original reply ([FR-1](#guest-bin--v01)) | `decided` |
| Guest idle timeout | 24 hours without activity | `decided` |
| Guest maximum lifetime | 7 days after creation | `decided` |

---

## Capacity estimate (back-of-the-envelope)

> Computed with the [limits](#limits) as of 2026-11-12. Recompute if a limit changes.

**Assumptions** (`estimate`): about **20 visitors a day**, each with one guest bin receiving **~50 requests**. An average captured request is **~7 KB**: the measured GitHub ping was 6.8 KB (`measured`). A day is about 100,000 seconds.

| Scenario | Captures per day | Average rate | Stored at once |
| --- | --- | --- | --- |
| **Typical** | 20 × 50 = **1,000** | ~0.01/s | ≤ 20 bins × 100 × 7 KB ≈ **14 MB** |
| **One busy honest bin** | 1,000 (daily cap) | ~0.01/s, bursts to 10/s | 100 × 7 KB ≈ 0.7 MB |
| **One abusive IP** (bins kept busy until their 7-day maximum) | 240 new bins/day × 7 days = 1,680 live bins × 1,000 = **1.68 million** | ~17/s | 1,680 × 100 × 256 KB ≈ **43 GB** |

**What this tells us:**

1. **Honest traffic is tiny.** Around 1,000 captures a day, a hundredth of a request per second. Throughput is not the design problem.
2. **Abuse is the design problem.** Every per-bin limit can be multiplied by creating more bins. That's why NFR-10 adds a **global ceiling**, which is the only limit an attacker can't multiply.
3. **The maximum lifetime turns unbounded growth into a ceiling, but a high one.** Without it, a bot could keep its bins alive forever by sending to them. With it, one IP tops out at about 1,680 live bins and 43 GB. The global ceiling (NFR-10) limits the rate, and the spend fuse ([ADR-0017](adr/0017-spend-fuse.md)) limits the total. A cap on live guest bins per IP was considered and rejected (open question 6).
4. **The read side changed.** With push updates (NFR-2), the open page no longer polls, so reads stay close to the number of captures instead of exceeding it. The cost moves to keeping connections open. That trade-off belongs to Phase 3.

---

## Constraints

- AWS as the cloud provider, with infrastructure in Terraform and CI/CD in GitHub Actions.
- Running cost close to $0/month (NFR-11).
- No custom domain at first. The default AWS-provided URLs are acceptable.

## Assumptions

- Senders deliver over HTTPS and treat `2xx` as success.
- Not every sender retries a failed delivery on its own. GitHub doesn't: a failed delivery is redelivered by hand from its settings page or API ([GitHub docs](https://docs.github.com/en/webhooks/using-webhooks/handling-failed-webhook-deliveries)). Stripe retries automatically, for up to 3 days ([Stripe docs](https://docs.stripe.com/webhooks#automatic-retries)).
- Almost all webhook bodies are below the maximum body size. Typical ones are 1–50 KB.
- Visitors accept that guest data is temporary.
- There are **no backups**: all data is temporary by design, so losing it in a disaster is an accepted risk.

## Open questions

| # | Question | Decided in |
| --- | --- | --- |
| 1 | ~~Should guest bins also have an absolute maximum lifetime?~~ **Decided:** yes. Requests and page visits both count as activity (FR-4, [limits](#limits)) | Phase 2 |
| 2 | ~~Is 24 hours the right guest idle window?~~ **Decided:** yes (FR-4, [limits](#limits)) | Phase 2 |
| 3 | ~~When a visitor signs up, does their guest bin carry over into the new account?~~ **Decided:** yes (FR-33). Later withdrawn with accounts (ADR-0015) | Phase 2 |
| 4 | ~~Account quota size and unit, pin limit, and retention options~~ **Withdrawn:** no accounts (ADR-0015) | Phase 4 |
| 5 | ~~Are backups needed once accounts keep data long-term?~~ **Withdrawn:** no long-term data without accounts (ADR-0015) | Phase 4 |
| 6 | ~~Should there be a cap on **live** guest bins per IP (not just creations per hour)?~~ **Decided:** no. What live bins can cost is bounded by the global ceiling, the ticket throttle and the spend fuse, and a cap would block people sharing one office or school IP ([TM-15](05-threat-model.md#volume-and-cost)) | Phase 5 |
| 7 | ~~What happens to a guest bin when its visitor signs in to an existing account?~~ **Decided:** a choice if there's room, otherwise it stays a guest bin (FR-33). Later withdrawn with accounts (ADR-0015) | Phase 2 |
| 8 | ~~FR-30: quota full and every request pinned?~~ **Decided:** pins have their own budget and don't count toward the quota (FR-30). Later withdrawn with accounts (ADR-0015) | Phase 2 |

## Out of scope

See [01-vision.md](01-vision.md#non-goals).
