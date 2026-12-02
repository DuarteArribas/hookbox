# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- A security policy (`SECURITY.md`): report vulnerabilities privately through GitHub, and test against your own deployment. Issue forms for bugs and feature requests, and a pull request checklist.
- A decommissioning guide (`docs/decommissioning.md`): stopping deploys, destroying prod and dev, removing GitHub's AWS settings, emptying the state bucket and destroying bootstrap, then checking the bill.
- The measured cost in `docs/06-cost-estimate.md`: $0.01 of usage in November 2026, the month everything was built, and $0.00 so far in December.
- The v0.1.0 retrospective (`docs/retrospective.md`): what went well, what didn't, what we'd change, and the accepted limits with what would change them. A "Lessons learned" summary in the README.
- The README opens with a link to try Hookbox live, a screenshot, status badges, a Highlights section with the measured numbers, and an architecture diagram.

## [0.1.0] - 2026-11-30

### Added

- Project documentation: vision, requirements, architecture with ADRs 0001–0017, detailed design, HTTP API contract (OpenAPI), threat model, cost estimate, risk register and backlog.
- README, contributing guide, MIT license and this changelog.
- `.editorconfig`.
- Pre-commit hooks: file hygiene, a secret scan (gitleaks), Ruff for Python, `terraform fmt` and TFLint, and a block on commits and pushes to `main`.
- Dependabot: weekly update pull requests for the pre-commit hooks, and dependency alerts.
- AWS account setup and checks (`docs/aws-account.md`), and ADR-0018 on the kind of AWS account.
- Day-to-day AWS access: an IAM user with MFA and the AWS CLI through `aws login`, with no access keys.
- Billing alert: a $1 monthly AWS budget that excludes credits, with forecast and actual email alerts.
- Terraform layout: `infra/bootstrap` and `infra/envs/dev`, with the AWS provider pinned and default tags; TFLint AWS rules.
- Terraform state bucket (versioned, encrypted, private, HTTPS only, old versions expire after 90 days), and the budget managed by Terraform. Dependabot updates for the Terraform providers.
- Remote state for `infra/envs/dev` in the state bucket, with S3-native locking.
- README: how to plan, apply and destroy the bootstrap and dev infrastructure.
- DynamoDB table for dev: single table, on-demand, TTL on `ttl`, and the sparse `byDelivery` index (keys only).
- Capture function core: finds the bin by capture token (`404` if unknown or expired), counts captures per second, minute and day (`429` with `Retry-After`), and stores each request as a detail then a summary, with bodies over 256 KB truncated. Storage errors reply `503`. Tests run offline with moto.
- Capture completes ADR-0005 steps 4 and 5: each capture restarts the bin's idle timer and counts it, and the oldest requests are evicted over the 100-request cap. Sender detection and titles for GitHub, Stripe, Slack and curl, and "retry of" labels from GitHub and Stripe delivery IDs. Unexpected errors reply `500` without internals. Structured JSON logs through an allow-list that refuses any field that could carry captured content or tokens.
- `capture` deployed in dev with Terraform: Python 3.15 on arm64 (256 MB, 5 s timeout), a least-privilege role limited to the table and its log group, an IPv4-only HTTP API with one capture route throttled to the global ceiling (10 req/s, bursts of 50), access logs without headers, query strings or paths, and 14-day log retention.
- Spend fuse in dev: an alarm topic with an email subscription, two alarms on the table's write units (about $1 in the last hour, $2 in the last 24 hours), and a `fuse` function that sets every route's throttle to zero when either fires. Its role may only read and change the stages of Hookbox's own API.
- Capture latency measured in dev (warm p95 162 ms, cold p95 2,473 ms); NFR-1 restated to accept cold starts (ADR-0019). A dev-only script to measure it.
- Page API function (`api`): create a bin (retry-safe with `Idempotency-Key`, 10 per IP per hour), open a bin with its view token (the same `404` for every failure, constant-time comparison), list requests with a cursor that carries only the sort key, get, rename and delete requests, delete the bin, and push tickets. Tests check every reply against `api/openapi.yaml`, and that one bin's token never opens another bin.
- `api/openapi.yaml`: page routes document `503` when storage is unavailable, and push tickets until the WebSocket API exists.
- Frontend project in `web/`: React, TypeScript and Vite, with a single dark terminal-style theme (FR-22, revised from light/dark). API types generated from `api/openapi.yaml`, and a typed client for creating and opening a bin. Prettier, ESLint and the type check run before each commit, Vitest and React Testing Library tests before each push. Dependabot updates for npm packages, after a 14-day cooldown.
- Terraform output `api_url` in dev: the page API's base URL, for the frontend.
- Page opens the visitor's bin: created on the first visit and kept in this browser (`localStorage`, ADR-0009), reopened on refresh, and replaced with a notice once expired. Shows the capture URL with a copy button, both deadlines, and who can see what is sent. Network errors and `503` keep the saved bin and offer a retry; a retried creation reuses its idempotency key, so it can't create a second bin.
- Inbox: the whole bin loaded at once and shown 50 at a time, with more on demand. Unread marks kept in this browser until a request is opened. Sorting (newest, oldest, unread first) and filtering (method, sender, time range) in the browser. A refresh button until live updates arrive.
- Inspector: a request's title, summary line (method, sender, source IP, protocol), received time in UTC or local time with its age and processing time, and a "retry of" link. Bodies by content type: JSON pretty-printed, form data as a table, XML indented, binary as a hex dump. Truncated bodies are marked. Sender headers shown first, all headers one click away. Copy the body, any header value, or the request as a `curl` command, with every captured value quoted so pasting it can't run anything (TM-23).
- Manage requests: rename a request, delete one, or delete all after confirmation (the URL keeps working). "New URL" deletes the bin after confirmation and opens a fresh one; if the delete fails, the current URL is kept.
- Keyboard and phone: arrow keys (or j/k) move through the inbox, Esc closes a request and returns focus to its row. On narrow screens the inspector scrolls into view, rows drop the size column, and hex dumps scroll inside their box so the page never scrolls sideways. A test checks every text colour against WCAG AA contrast.
- Page API deployed in dev: the `api` function with its own least-privilege role, nine routes on the HTTP API with the page throttles (reads 5/s, bin creation 1/s, tickets 0.5/s, changes 2/s), and CORS for the page's origin (the local dev server until the site exists).
- Site hosting in dev: a private, encrypted S3 bucket readable only by the site's CloudFront distribution (OAC), HTTPS only, and security headers on every response: a Content-Security-Policy that runs only the site's own scripts and forbids framing, HSTS, `X-Frame-Options: DENY`, `nosniff` and `Referrer-Policy: no-referrer`. The API's CORS allows the site's address. `scripts/deploy-site.sh` builds and uploads the site, with long caching for hashed files and none for `index.html`. ADR-0020 records the deploy method and the CSP.
- WebSocket API in dev for live updates: a `live` stage whose `$connect` route runs a new `push` function, throttled like push tickets (0.5/s, bursts of 5), without access logs. `push` refuses every connection until ticket checks arrive. The ticket route now returns the connection address instead of `503`. The site's CSP allows `wss://` to API Gateway. The spend fuse shuts every stage of both APIs. The page sends no keep-alive: quiet pages reconnect about every 10 minutes.
- `push` checks tickets: a connection opens only with a ticket that exists, hasn't been used and hasn't expired, and the ticket is used up in the same step, so it works once. The connection is stored with the bin for up to 2 hours. Every attempt is logged with its outcome, never with the ticket.
- Live updates from capture: each new request is sent as a summary to the bin's open pages, at most its 10 newest connections, in parallel and within 1 second. Connections reported as gone are deleted. A failed push never fails the capture. Connection records now sort by connect time. `capture` may send only to the WebSocket API's `live` stage.
- The page updates live: new requests appear in the inbox by themselves, as unread, within about a second. The page keeps a connection open and, after any close, reconnects with growing, randomised waits, then re-lists the bin so nothing missed while disconnected is lost. A badge shows whether the inbox is live or reconnecting. If the bin has expired, the page shows the expired notice. The refresh button stays, for a manual re-list.
- Freshness measured (NFR-2): `web/scripts/measure-freshness.mjs` opens a live connection like the page, sends webhooks and times each push. In dev: p50 381 ms, p95 859 ms over 50 sends, within the 1 s target. The measurement found that pushes were throttled by the WebSocket stage's default limit, sized for tickets; it now allows the most pushes there can be (100 per second, bursts of 500). Each failed push is logged with its reason.
- CI's identity in AWS, in `infra/bootstrap`: GitHub Actions signs in with OIDC, with no stored keys. A plan role for this repository's pull requests reads configuration but not data (no table items, log contents or objects other than the Terraform state). A deploy role for `main` may use only Hookbox's services, and may create or change only function roles that carry the permissions boundary `hookbox-app-boundary`. The dev function roles now carry that boundary. ADR-0021 records the permissions.
- Pull request workflow: a gitleaks scan of the pull request's commits, every pre-commit hook, `terraform validate`, the Python and frontend tests and the frontend build, with no AWS access; then `terraform plan` for dev with the plan role, shown on the run's summary page. Actions are pinned to commits and kept current by Dependabot after a 14-day cooldown. Dev's `alert_email` is marked sensitive, so plans never show it. The CI roles now match the repository by GitHub's immutable IDs, and the Terraform lock files record provider checksums for Linux as well as macOS.
- Continuous deployment to dev: every merge to `main` makes a fresh plan with the deploy role and applies it, unless it would destroy or replace anything, in which case it stops for a manual apply (ADR-0022). The site is built in a job without AWS access and uploaded by `scripts/upload-site.sh`, then `scripts/smoke-test.sh` captures a request and reads it back. One deploy runs at a time, and the workflow can be run by hand to redeploy.
- The repository is public (ADR-0023). A ruleset on `main` allows changes only through pull requests, merged by squash, whose `checks` and `terraform plan (dev)` jobs pass, with no force-pushes. GitHub secret scanning and push protection are on, and CI's gitleaks scans the whole history.
- Terraform module `infra/modules/hookbox`: every resource of one environment, defined once, with the environment's name, alert email, extra CORS origins and fuse thresholds as inputs. `infra/envs/dev` now calls it, and `moved` blocks carry dev's existing resources over to their new addresses without changing anything in AWS.
- A prod environment, `infra/envs/prod`, built from the same module with its own state, and created and changed only by the pipeline. Pull requests plan dev and prod as two checks. Every merge deploys dev, smoke-tests it, then deploys and smoke-tests prod. The deploy steps live in a reusable workflow, `deploy.yml`.
- Alarms in prod (ADR-0024): HTTP API server errors, a surge of client errors, WebSocket failures to run `push`, errors in the spend fuse itself, capture latency above 3 s at p95, and table write throttling. Each emails the operator through the alarm topic within minutes, and again when it clears. With the fuse's alarms, the account uses exactly CloudWatch's 10 free alarm metrics.
- A CloudWatch dashboard per environment: both APIs' requests, errors and latency, each function's errors, duration, invocations and throttles, live connections, the table's capacity and throttling, and every alarm's state. A `dashboard_url` output opens it. Every log group keeps 14 days of logs.
- A runbook (`docs/runbook.md`): where to look, what each alarm means and what to do, resetting the spend fuse, rolling back, and the common failures of deploys, CI and alarm emails.
- ADR-0025: infrastructure security scanning on pull requests (ADR-0012) is deferred, with what covers that risk meanwhile and when to add a scanner.

[Unreleased]: https://github.com/DuarteArribas/hookbox/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/DuarteArribas/hookbox/releases/tag/v0.1.0
