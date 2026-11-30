# 03: Architecture

> **Phase:** 3, Architecture design · **Status:** Approved (2026-11-12), revised during Phase 4 (accounts withdrawn, re-list on reconnect), Phase 5 (spend fuse), Phase 7 (ADR-0020 to ADR-0025, deploy flow) · **Last updated:** 2026-11-30
> Builds on [02-requirements.md](02-requirements.md). Each significant decision is recorded as an ADR in [adr/](adr/).

## Conventions

- **Stable IDs.** Drivers (D1…), requirements (FR-/NFR-) and ADRs keep their IDs forever. A changed item keeps its ID; a dropped one is marked withdrawn; new ones get the next free number. References therefore never need renumbering, and searching for an ID shows everything that depends on it.
- **One home per fact.** Living docs link to values instead of copying them: limits live in the [requirements limits table](02-requirements.md#limits), traffic numbers in the [capacity estimate](02-requirements.md#capacity-estimate-back-of-the-envelope). ADRs are the exception: they record what was known when the decision was made.

## Architecture drivers

The requirements that shape the architecture the most. Every design decision is checked against them.

| # | Driver | From |
| --- | --- | --- |
| D1 | New requests are **pushed** to an open page within the freshness target | NFR-2 |
| D2 | A `200` reply to a sender means the request **is stored** | NFR-5 |
| D3 | Capture meets its latency target, including **cold starts** at low traffic | NFR-1 |
| D4 | Running cost close to **zero** | NFR-11 |
| D5 | A **global ceiling** on capture traffic that per-bin limits can't bypass | NFR-10 |
| D6 | Expired data is **never shown**, even before it's physically deleted | FR-4, FR-14 |
| D7 | Nobody can see another person's bins or requests | NFR-7 |

## Logical design

The parts of the system and how data flows between them, before choosing specific services.

**Capture order:** look up the capture token → check limits → **save** → update the bin → evict over-cap requests → notify open pages → reply `200` ([ADR-0005](adr/0005-capture-path.md)). Saving comes before anything else is told (D2, write-then-notify: the database is the source of truth). There is no queue; if the save fails, the reply is `503` and the sender retries. Notification errors never change the reply.

**Identifiers:** each bin has an internal, stable ID used by its requests, and a separate secret capture token that can be rotated. Tokens are created by the server from a cryptographically secure random source.

**Bins:** there are no user accounts ([ADR-0015](adr/0015-guest-only-no-accounts.md)). The bin is the top-level item and holds its own view token.

**Data:** everything is stored in DynamoDB ([ADR-0004](adr/0004-dynamodb.md)). Expiry uses per-item TTL for removal and filtering on every read for hiding; explicit user deletions are immediate ([ADR-0007](adr/0007-expiry-ttl.md)). Push messages carry a summary of the new request; the page fetches the full request through the API.

**Frontend:** a single-page app (React, TypeScript, Vite) served as static files from a private S3 bucket through CloudFront. The browser renders the UI, calls a JSON API, and receives live updates over a push connection ([ADR-0003](adr/0003-frontend-react-spa.md)).

**Push:** open pages keep a WebSocket connection held by API Gateway. A page proves access with a short-lived, single-use ticket obtained from the API. Connection IDs are stored per bin; the capture service pushes summaries to them. On reconnect, the page re-lists the bin: push is a hint, the database is the truth ([ADR-0006](adr/0006-push-websocket-tickets.md), [ADR-0016](adr/0016-relist-on-reconnect.md)).

## System context

Who and what Hookbox talks to. Hookbox is one box here; the next diagram opens it.

```mermaid
flowchart LR
  dev["Developer<br/>(guest, in a browser)"]
  sender["Webhook sender<br/>(GitHub, Stripe, curl…)"]
  maint["Maintainer"]
  hb[["Hookbox"]]
  gh["GitHub<br/>(code, Actions)"]

  dev -- "creates bins,<br/>watches requests" --> hb
  dev -. "configures<br/>the capture URL" .-> sender
  sender -- "sends webhooks<br/>to a capture URL" --> hb
  hb -- "alarm<br/>emails" --> maint
  maint -- "merges<br/>changes" --> gh
  gh -- "deploys" --> hb
```

## Containers

What runs where. Every box inside AWS exists once per environment (`dev`, `prod`), named `hookbox-<env>-…` ([ADR-0011](adr/0011-terraform-layout-and-state.md)).

```mermaid
flowchart TB
  browser["Browser<br/>React SPA"]
  sender["Webhook sender"]
  maint["Maintainer"]

  subgraph aws["AWS, us-east-1"]
    cf["CloudFront"]
    site[("S3 site bucket<br/>private, read via OAC")]
    http["API Gateway<br/>HTTP API<br/>throttling, CORS"]
    ws["API Gateway<br/>WebSocket API<br/>holds open connections"]
    capture["λ capture"]
    api["λ api"]
    push["λ push"]
    db[("DynamoDB<br/>on-demand, TTL")]
    cw["CloudWatch<br/>metrics, logs, alarms"]
    sns["SNS topic"]
    fuse["λ fuse"]
  end

  browser -- "page files" --> cf --> site
  browser -- "JSON API<br/>+ view token" --> http
  sender -- "webhook" --> http
  http -- "capture<br/>route" --> capture
  http -- "page<br/>routes" --> api
  browser <-- "WebSocket" --> ws
  ws -- "connect" --> push
  capture -- "send summary<br/>to connection" --> ws
  capture -- "bin lookup, counters,<br/>store, connections" --> db
  api -- "bins, requests,<br/>tickets" --> db
  push -- "tickets,<br/>connections" --> db
  cw -- "alarm" --> sns -- "email" --> maint
  cw -- "spend alarm" --> fuse -- "throttle to 0" --> http
  fuse -- "throttle to 0" --> ws
```

- **API Gateway** is the only way into the code: it accepts HTTPS, applies throttling and CORS, and invokes a function. No function is reachable directly.
- **Routes** map a method and path to a function. The capture URL's route goes to `capture`; every route the page calls (create bin, list requests, get a ticket, …) goes to `api`. Exact paths are defined in the API design (Phase 4).
- **The browser never accesses DynamoDB directly.** It has no AWS credentials, and every read goes through `api`, which checks the view token, hides expired items and applies limits (D6, D7).
- **The WebSocket API is both an entrance and an exit.** Pages connect *in* through it, and `capture` sends pushes *out* through it by calling it with a connection ID.
- **The WebSocket runs only between the browser and the WebSocket API.** The functions never hold a socket. The WebSocket API calls `push` when a page connects, and `capture` asks it to send a message to a stored connection ID. Disconnects aren't handled: a stale connection is removed when a push to it fails, or by TTL ([04 detailed design](04-detailed-design.md#not-access-patterns)).
- **One function per job** ([ADR-0014](adr/0014-lambda-function-per-job.md)): `capture` for the capture URL, `api` for the page, `push` for connections, and `fuse`, which shuts every public route when usage passes the spend fuse ([ADR-0017](adr/0017-spend-fuse.md)).
- Every component reports metrics and logs to CloudWatch (arrows omitted).
- Table and key design: see [04 detailed design](04-detailed-design.md#key-design).

## Flows

### Capture

The steps and their failure handling are defined in [ADR-0005](adr/0005-capture-path.md). Every reply travels back through the HTTP API.

```mermaid
sequenceDiagram
  autonumber
  participant S as Webhook sender
  participant H as HTTP API
  participant C as λ capture
  participant D as DynamoDB
  participant W as WebSocket API
  participant B as Open page

  S->>H: request to the capture URL
  Note over H: Over the global ceiling → 429, no code runs
  H->>C: invoke
  C->>D: look up bin by capture token
  alt unknown or expired bin
    C-->>S: 404
  end
  C->>D: increment bin counter, if under the limit
  alt over the limit
    C-->>S: 429 + Retry-After
  end
  C->>D: store the request
  alt store failed
    C-->>S: 503 (the sender retries)
  end
  C->>D: update bin last activity
  C->>D: evict oldest requests over the cap
  C->>D: read the bin's connection IDs
  C->>W: send summary to each connection (time-boxed, errors ignored)
  W->>B: summary
  Note over C,W: Connections reported as gone are deleted
  C-->>S: 200
  B->>H: fetch the full request (view token)
```

### Opening a bin as a guest

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant F as CloudFront + S3
  participant H as HTTP API + λ api
  participant D as DynamoDB
  participant W as WebSocket API + λ push

  B->>F: load the page
  F-->>B: SPA files
  alt no view token in localStorage
    B->>H: create guest bin
    H->>D: per-IP counter, if under the limit
    H->>D: create bin, with capture token and view token
    H-->>B: capture URL + view token
    Note over B: Keep the view token in localStorage
  end
  B->>H: list requests (view token in header)
  H->>D: read, hiding expired items
  H-->>B: requests
  B->>H: request a push ticket (view token in header)
  H->>D: store ticket (single use, expires in seconds)
  H-->>B: ticket
  B->>W: connect with ticket
  W->>D: consume ticket, store connection → bin (with TTL)
  W-->>B: connected, or refused if the ticket is invalid
  Note over B,W: On every reconnect: new ticket, connect, then re-list the bin's requests
```

The guest pastes the capture URL into the sender's settings. From then on, the capture flow above delivers new requests to this page.

### Expiry

Nothing runs on a schedule. Everything temporary carries an expiry time ([ADR-0007](adr/0007-expiry-ttl.md)):

| Item | Expires | How |
| --- | --- | --- |
| Requests, guest bins | By the rules in [02 requirements](02-requirements.md#limits) | Every read hides expired items; DynamoDB TTL deletes them some time later |
| Push tickets | Seconds after issue, or on first use | Consumed on connect; TTL removes unused ones |
| Connection records | Maximum connection duration | Deleted when a push reports them gone; TTL removes the rest. Reads skip expired ones |
| Rate-limit counters | End of their time window | TTL |

Explicit deletes by the user are immediate.

### Deploy

([ADR-0011](adr/0011-terraform-layout-and-state.md), [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md))

```mermaid
sequenceDiagram
  autonumber
  actor M as Maintainer
  participant G as GitHub Actions
  participant I as AWS IAM (OIDC)
  participant T as Terraform state (S3)
  participant Dev as AWS dev
  participant Prod as AWS prod

  M->>G: open a pull request
  Note over G: Secret scan, hooks (format, lint, type check), terraform validate, tests, build: no AWS access
  G->>I: GitHub identity token (pull request)
  I-->>G: temporary plan-role credentials
  G->>T: terraform plan for dev (and prod, from M8), shown on the pull request
  M->>G: merge to main
  G->>I: GitHub identity token (main branch)
  I-->>G: temporary deploy-role credentials
  G->>Dev: fresh terraform plan
  alt the plan would destroy anything
    Note over G: Stop. Nothing applied (ADR-0022)
  end
  G->>Dev: terraform apply
  Note over G: Build the SPA in a job without AWS access
  G->>Dev: upload SPA (deploy role)
  G->>Dev: smoke test: capture a request, read it back
  alt smoke test fails
    Note over G: Stop. Prod is untouched
  end
  G->>Prod: terraform apply, upload SPA
  G->>Prod: smoke test
```

Before the first run, the maintainer applies `infra/bootstrap` once from their machine. It creates the state bucket, the trust between AWS and GitHub, and the plan and deploy roles ([ADR-0021](adr/0021-ci-role-permissions.md)). Only one deploy runs at a time; a newer one waits.

## Decisions

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](adr/0001-record-architecture-decisions.md) | Record architecture decisions as ADRs | Accepted |
| [0002](adr/0002-serverless-architecture.md) | Serverless architecture on AWS (Lambda, API Gateway, managed storage) | Accepted |
| [0003](adr/0003-frontend-react-spa.md) | React + TypeScript single-page app on S3 + CloudFront | Accepted |
| [0004](adr/0004-dynamodb.md) | DynamoDB (on-demand) as the database, bodies stored in items | Accepted, amended by [0015](adr/0015-guest-only-no-accounts.md) |
| [0005](adr/0005-capture-path.md) | Capture path: direct, ordered separate writes, inline notify | Accepted, amended by [0015](adr/0015-guest-only-no-accounts.md) |
| [0006](adr/0006-push-websocket-tickets.md) | Push over API Gateway WebSockets, authenticated with short-lived tickets | Accepted, amended by [0016](adr/0016-relist-on-reconnect.md) |
| [0007](adr/0007-expiry-ttl.md) | Expiry with per-item TTL and read-time filtering | Accepted, amended by [0015](adr/0015-guest-only-no-accounts.md) |
| [0008](adr/0008-rate-limiting.md) | Rate limiting: API Gateway throttling (global) + DynamoDB counters (per bin, per IP) | Accepted |
| [0009](adr/0009-view-token-storage.md) | View token in localStorage, sent in a header; XSS prevented at the source | Accepted, amended by [0015](adr/0015-guest-only-no-accounts.md) |
| [0010](adr/0010-region-us-east-1.md) | Deploy to us-east-1 | Accepted |
| [0011](adr/0011-terraform-layout-and-state.md) | Terraform: S3 remote state, dev + prod in one account, env folders, bootstrap config | Accepted |
| [0012](adr/0012-ci-cd-github-actions-oidc.md) | CI/CD: GitHub Actions, OIDC, plan and deploy roles, continuous deployment with smoke tests | Accepted |
| [0013](adr/0013-observability-cloudwatch.md) | Observability: CloudWatch metrics, structured logs, alarms via SNS | Accepted |
| [0014](adr/0014-lambda-function-per-job.md) | One Lambda function per job: capture, page API, push connections | Accepted, amended by [0017](adr/0017-spend-fuse.md) |
| [0015](adr/0015-guest-only-no-accounts.md) | Guest-only: no user accounts; the bin is the top-level item | Accepted |
| [0016](adr/0016-relist-on-reconnect.md) | Re-list the whole bin on reconnect instead of fetching only newer requests | Accepted |
| [0017](adr/0017-spend-fuse.md) | A spend fuse: a usage alarm shuts every public route | Accepted |
| [0018](adr/0018-classic-aws-account.md) | A classic AWS account ("Sign up for AWS (advanced)") on the Free plan | Accepted |
| [0019](adr/0019-accept-cold-starts.md) | Keep serverless capture and accept cold starts (reviews 0002's reversal trigger) | Accepted |
| [0020](adr/0020-site-deploy-and-csp.md) | Site files uploaded by a deploy script; the CSP allows API Gateway in the region | Accepted |
| [0021](adr/0021-ci-role-permissions.md) | CI roles: plan reads configuration but not data; deploy is limited to Hookbox's services and bounded IAM | Accepted |
| [0022](adr/0022-deploys-stop-on-destroy.md) | Automatic deploys stop when the plan would destroy anything | Accepted |
| [0023](adr/0023-public-repository.md) | The repository is public: a ruleset protects `main`, GitHub scans for secrets | Accepted |
| [0024](adr/0024-lean-alarms.md) | Six alarms in prod, within CloudWatch's 10 free alarm metrics | Accepted |
| [0025](adr/0025-defer-infrastructure-scanning.md) | Infrastructure security scanning deferred; what covers the risk meanwhile | Accepted |

## Open questions

1. ~~**Authentication for accounts (v0.2)**~~ **Withdrawn:** there are no accounts ([ADR-0015](adr/0015-guest-only-no-accounts.md)).
