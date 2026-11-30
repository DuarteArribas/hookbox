# 05: Threat model

> **Phase:** 5, Security and risk · **Status:** Approved (2026-11-18), revised during Phase 7 (TM-23, TM-3, TM-7, TM-15, TM-24, TM-19, TM-20, TM-25) · **Last updated:** 2026-11-30
> Builds on [03-architecture.md](03-architecture.md) and [04-detailed-design.md](04-detailed-design.md). Covers v0.1. Later versions get their own review.

## Conventions

- Threats are numbered **TM-n** and follow the same stable-ID rules as requirements: never renumbered or reused.
- Threats are grouped with **STRIDE**: **S**poofing, **T**ampering, **R**epudiation, **I**nformation disclosure, **D**enial of service (including running up the bill), **E**levation of privilege.
- **Status:**
  - `designed`: already handled by a decision or requirement, linked in the row.
  - `agreed`: a new mitigation agreed in this phase. This file is its record, unless the row links elsewhere.
  - `proposed`: a new mitigation from this phase, not yet agreed.
  - `accepted`: the risk is known and accepted, with the reason in the row.
  - `open`: needs a decision in this phase.
  - `withdrawn`: no longer applies. The ID is kept.

## What we protect

| Asset | Why it matters |
| --- | --- |
| **Captured requests** | Real webhooks can carry signing secrets, `Authorization` headers, API keys and personal data |
| **View tokens** | A view token reads a bin. Only its hash is stored ([ADR-0009](adr/0009-view-token-storage.md)) |
| **Capture tokens** | A capture token only **adds** requests to a bin. It can't read anything. Stored as is |
| **The AWS account and its bill** | Pay-per-use: an attack that doesn't break Hookbox can still make it expensive. On the AWS **Free plan**, nothing is charged, but the account **closes** when its credits run out or after six months, whichever comes first ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)). A cost attack then shuts down every environment instead of producing a bill. To run longer, the account must move to the Paid plan, and from then on cost attacks become charges |
| **Availability of capture** | [NFR-4](02-requirements.md#non-functional-requirements): 99.5% successful capture responses |

## Who might attack

- **Anyone on the internet.** Every endpoint is public, and bins cost nothing to create.
- **Someone holding a leaked capture URL.** URLs end up in sender settings, shell history, chat messages and screenshots.
- **The content itself.** Every captured field (body, headers, path, query, detected title) is written by whoever sent the request.
- **Someone using Hookbox as free storage,** for example as a dead drop: malware sends stolen data to a bin, and its operator reads it later.
- **Someone after the AWS account or the CI pipeline** rather than the app.

## Trust boundaries

1. **Internet → API Gateway.** Everything arriving is untrusted. API Gateway is the only way in ([03](03-architecture.md#containers)).
2. **Captured content → the page.** Content is stored untouched and shown to the bin's viewer, so it crosses into the browser.
3. **GitHub Actions → AWS.** CI deploys through OIDC roles ([ADR-0012](adr/0012-ci-cd-github-actions-oidc.md)).
4. **Operator → AWS account.** Console and CLI access by the operator.

## Threats

### Tokens and access

| ID | Threat | STRIDE | What stops it | Status |
| --- | --- | --- | --- | --- |
| TM-1 | Guessing a capture token, view token or ticket | S, I | At least 128 random bits ([FR-1](02-requirements.md#guest-bin--v01)). The same `404` for a missing bin, an expired bin and a wrong token, and view tokens compared in constant time ([NFR-7](02-requirements.md#non-functional-requirements), [04 AP-12](04-detailed-design.md#how-each-pattern-is-answered)) | `designed` |
| TM-2 | Fake requests sent through a leaked capture URL | S, T | Per-bin rate and daily caps bound the volume ([04](04-detailed-design.md#rate-limits-and-caps)). "New URL" replaces the bin ([FR-3](02-requirements.md#guest-bin--v01)). Signature verification in the browser (FR-32, v0.2) tells real deliveries from fakes. Existing requests can't be changed with a capture token | `accepted`: a capture URL is a bearer secret by design |
| TM-3 | View token stolen by script injected through captured content (stored XSS) | I, E | Every captured field is displayed as text, and a strict Content-Security-Policy is sent ([NFR-17](02-requirements.md#non-functional-requirements)): only the site's own scripts run. Its `connect-src` allows any API Gateway API in the region, not only ours, which is accepted in [ADR-0020](adr/0020-site-deploy-and-csp.md) | `designed` |
| TM-4 | View token leaked through URLs or logs | I | The token travels in a header, never in a URL ([ADR-0009](adr/0009-view-token-storage.md)). Logs never contain tokens, headers or bodies ([ADR-0013](adr/0013-observability-cloudwatch.md)). API Gateway access logs use a format with no request headers | `designed`, plus `agreed` |
| TM-5 | Database contents exposed (a leaked export, an over-broad role) | I | Encryption at rest ([NFR-8](02-requirements.md#non-functional-requirements)). View tokens stored as hashes. One execution role per function ([ADR-0014](adr/0014-lambda-function-per-job.md)). Two exceptions: the idempotency record holds a view token in plain text for minutes ([04 rules](04-detailed-design.md#rules)), and capture tokens are stored as is | `accepted`: whoever can read the table already sees every request, and a capture token adds nothing beyond injecting requests |
| TM-6 | A bug lets one bin's view token reach another bin | E | One central AP-12 check on every page call. Keys are always built from the bin ID that passed the check, and routes are nested under it ([04](04-detailed-design.md#choices)). The list `cursor` carries only the sort key: the server rebuilds the partition key from the checked bin ID, so a cursor from another bin can't redirect a query. Automated tests call every route of one bin with another bin's token and expect `404` | `designed`, plus `agreed` |
| TM-7 | The page framed by another site to trick clicks on delete or "New URL" (clickjacking) | T | The Content-Security-Policy includes `frame-ancestors 'none'` ([NFR-17](02-requirements.md#non-functional-requirements)), and `X-Frame-Options: DENY` covers older browsers ([ADR-0020](adr/0020-site-deploy-and-csp.md)) | `agreed` |
| TM-8 | Another site makes the browser call the page API (CSRF) | T | Not possible: the view token is sent in a header by the page's own script, never as a cookie, so other sites can't attach it ([ADR-0009](adr/0009-view-token-storage.md)) | `designed` |

### Captured data

| ID | Threat | STRIDE | What stops it | Status |
| --- | --- | --- | --- | --- |
| TM-9 | Secrets or personal data in captured requests, exposed later | I | Stored for at most the guest maximum lifetime, deleted on request ([FR-13](02-requirements.md#inbox--v01)), encrypted, never logged ([NFR-9](02-requirements.md#non-functional-requirements)). The page tells visitors who can see what they send, for how long, and not to send production secrets ([FR-35](02-requirements.md#guest-bin--v01)) | `designed`, plus `agreed` |
| TM-10 | Hookbox used as free storage or a dead drop | (abuse) | Bins expire within the guest maximum lifetime and hold at most the request cap, with bodies cut at the maximum body size ([limits](02-requirements.md#limits)). Bins can't be listed or discovered | `accepted` |
| TM-11 | ~~Custom responses (FR-31) used to serve content from Hookbox's domain~~ | (abuse) | This model covers v0.1 only. v0.2 gets its own review | `withdrawn` |
| TM-23 | "Copy as curl" ([FR-20](02-requirements.md#inspector--v01)) turns a crafted header or body into a shell command that runs on the developer's machine when pasted (command injection). *Found in Phase 7* | T, E | Every captured value in the command is single-quoted for POSIX shells, so the shell treats it as data. Binary bodies travel as base64. Tested with hostile headers and bodies. The command targets POSIX shells (bash, zsh), not Windows `cmd` or PowerShell | `agreed` |

### Volume and cost

| ID | Threat | STRIDE | What stops it | Status |
| --- | --- | --- | --- | --- |
| TM-12 | Flooding one bin | D | Per-bin second, minute and day counters answer `429` ([04](04-detailed-design.md#rate-limits-and-caps)) | `designed` |
| TM-13 | Many bins from many IP addresses (a botnet, cloud machines), multiplying every per-bin limit | D | The per-IP creation limit slows one address. The **global capture ceiling** ([limits](02-requirements.md#limits)) caps the rate, and it's the one rate an attacker can't multiply. It must allow honest bursts, so it can't bound a month's cost: the **spend fuse** shuts every public route when database writes pass about $1 in an hour or $2 in 24 hours ([ADR-0017](adr/0017-spend-fuse.md)). A billing alert warns the operator ([NFR-11](02-requirements.md#non-functional-requirements)) | `agreed` |
| TM-14 | Flooding the page API | D | API Gateway throttling per route ([page API throttle](02-requirements.md#limits)). The spend fuse covers these routes too ([ADR-0017](adr/0017-spend-fuse.md)) | `agreed` |
| TM-15 | Holding many WebSocket connections open, which is billed per connection-minute | D | A ticket needs a view token, but bins are free to create. Each connection ends after 2 hours at most, so the ticket throttle (0.5 per second) bounds open connections to about 0.5 × 7,200 s = 3,600 (Little's law): at most about $39 a month if held all month. The page's own connections close after 10 idle minutes ([04 reconnecting](04-detailed-design.md#reconnecting)), but a hostile client can keep its connections busy, so the bound stays 3,600. `$connect` has the same throttle as tickets, so trying tickets can't run `push` faster. Whether API Gateway bills the messages a client sends that match no route is `unverified`. The WebSocket API keeps no access logs (they need an account-wide logging role), so attempts refused before `push` runs, and messages on open connections, show only in its CloudWatch metrics. No cap on live bins per IP, which would block shared office or school IPs ([02 open question 6](02-requirements.md#open-questions)) | `agreed` |
| TM-16 | Large requests: every capture up to the platform limit still runs the function and is billed, even though only the maximum body size is stored | D | Requests over the [platform limits](02-requirements.md#limits) are refused before any code runs. Per-bin counters, the global ceiling and the spend fuse bound the rest | `accepted` |
| TM-24 | Fan-out amplification: an attacker opens many connections to their own bin, then sends it webhooks, so each capture becomes many billed push messages. Up to about 3,600 connections (TM-15) × 10 captures per second (the global ceiling) would be about 36,000 messages per second. The spend fuse doesn't see messages. *Found in Phase 7* | D | A capture is pushed to at most the 10 newest connections of its bin ([push fan-out](02-requirements.md#limits)), so the worst case is about 100 messages per second (about $0.36 an hour). The connection query reads only those 10, so reads don't grow either. Capping connections per bin instead was rejected: bins are free, so an attacker would spread over more bins, and the global number of connections is already bounded by TM-15 | `agreed` |
| TM-17 | IPv6 makes per-IP limits useless (one user usually controls a whole /64 block) | D | The HTTP API accepts IPv4 only unless dual-stack is switched on ([AWS docs](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-ip-address-type.html)). Hookbox stays IPv4-only. If dual-stack is ever enabled, per-IP counters must count per /64 prefix | `agreed` |

### The AWS account and the pipeline

| ID | Threat | STRIDE | What stops it | Status |
| --- | --- | --- | --- | --- |
| TM-18 | AWS account takeover: data, deletion, or resources started for the attacker's benefit (for example, crypto-mining) | S, E | Milestone M0: MFA on the root user and no access keys for it, day-to-day access through a separate identity with MFA, no long-lived access keys anywhere, and budget alarms | `agreed` |
| TM-19 | The CI pipeline abused to reach AWS | E | OIDC with no stored keys, trusted only for this repository's pull requests (plan role) and `main` (deploy role), with exact matches on the repository's immutable IDs, never names or wildcards, so a renamed or re-created repository doesn't match. Forks get no AWS access. The plan role reads configuration but not data. The deploy role is limited to Hookbox's services and can create only roles bounded by `hookbox-app-boundary`, so it can't escalate ([ADR-0012](adr/0012-ci-cd-github-actions-oidc.md), [ADR-0021](adr/0021-ci-role-permissions.md)) | `designed` |
| TM-20 | A malicious or compromised dependency (supply chain) | T, E | Lock files committed, few dependencies, automated dependency alerts in the repository. Dependency updates wait 14 days before they are proposed. In CI, a dependency runs with the CI role's permissions, which are limited for that reason ([ADR-0021](adr/0021-ci-role-permissions.md)) | `agreed` |
| TM-21 | Terraform state read by someone it wasn't meant for | I | Private S3 bucket with versioning and encryption, all public access blocked ([ADR-0011](adr/0011-terraform-layout-and-state.md)). No secrets in Terraform code. v0.1 has no third-party secrets to store | `designed` |
| TM-25 | The public repository used against Hookbox: secrets committed and exposed, details in public CI logs, or a stranger's pull request running code in CI. *Found in Phase 7* | I, E | The history was searched before publishing (ADR-0023). GitHub secret scanning and push protection, gitleaks over the whole history on every pull request, and the local hooks. CI logs show only non-secret identifiers (account ID, addresses, bucket names). Fork pull requests get no AWS access and no secrets, and a first-time contributor's runs wait for approval. A ruleset lets changes reach `main` only through pull requests with passing checks ([ADR-0023](adr/0023-public-repository.md)) | `agreed` |

### Repudiation

| ID | Threat | STRIDE | What stops it | Status |
| --- | --- | --- | --- | --- |
| TM-22 | Someone denies having sent or deleted something | R | There are no accounts ([ADR-0015](adr/0015-guest-only-no-accounts.md)), so there is nobody to hold to account. Logs record request IDs, bin IDs and source IPs for the operator's own investigations | `accepted` |

## Open questions

| # | Question | Decided in |
| --- | --- | --- |
| 1 | ~~Global capture ceiling and page API throttle values (TM-13, TM-14)~~ **Decided:** see [limits](02-requirements.md#limits), plus the spend fuse ([ADR-0017](adr/0017-spend-fuse.md)) | Phase 5 |
| 2 | ~~Cap on live guest bins per IP (TM-15)~~ **Decided:** no cap | Phase 5 |
| 3 | ~~Cross-bin access tests (TM-6)~~ **Decided:** yes | Phase 5 |
| 4 | ~~Does API Gateway bill requests it refuses with `429`? How do the fuse alarms evaluate?~~ **Answered:** refused requests aren't billed, and alarms use sliding windows checked every minute ([06](06-cost-estimate.md)) | Phase 5 |
