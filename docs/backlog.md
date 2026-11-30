# Backlog

> **Phase:** 6, Planning · **Status:** Approved (2026-11-18) · **Last updated:** 2026-11-30
> The plan for v0.1, from the [requirements](02-requirements.md), [design](04-detailed-design.md), [threat model](05-threat-model.md) and [ADRs](adr/). Each milestone's items become GitHub Issues when that milestone starts.

## Conventions

- **Milestones** M0–M9 run in order. A milestone is done when every item meets its "done when", the docs it touches are updated, and nothing it deployed is left running unintentionally.
- **Items** are numbered `M<milestone>-<n>` and keep their number when they become issues (the issue title starts with it). Each item should fit in one pull request.
- **Refs** link each item to the requirements, decisions or threats it implements. An item with no ref needs a reason.
- **Everything deployed before M8 is dev only.**

## M0: Foundations

The repository's standard files and tooling, then the AWS account. The account is created **last**: the Free plan's six months start at sign-up ([R-3](07-risk-register.md#risks)).

| Item | Done when | Refs |
| --- | --- | --- |
| M0-1 | `README.md`: what Hookbox is, features, prerequisites, setup, usage, configuration, structure, tests, roadmap, license. Describes the project as it is now | — |
| M0-2 | `LICENSE` chosen and added | — |
| M0-3 | `CONTRIBUTING.md`: setup, branch naming, Conventional Commits, the pull request process | — |
| M0-4 | `CHANGELOG.md` in Keep a Changelog format, with an `[Unreleased]` section | — |
| M0-5 | `.editorconfig`, formatter and linter configuration for Python and Terraform, and pre-commit hooks that run them, a secret scan, and block commits and pushes to `main`. TypeScript tooling comes with the frontend project (M5-1) | [R-5](07-risk-register.md#risks), [TM-20](05-threat-model.md#the-aws-account-and-the-pipeline) |
| M0-6 | Dependency alerts and security updates switched on in the repository. `.github/dependabot.yml` covers each package manager in use (pre-commit today); a pull request that adds a package manager adds its entry | [TM-20](05-threat-model.md#the-aws-account-and-the-pipeline) |
| M0-7 | AWS account created on the Free plan. Every service Hookbox needs is confirmed as available on it | [R-3](07-risk-register.md#risks), [06](06-cost-estimate.md) |
| M0-8 | Root user: MFA on, no access keys. A separate day-to-day identity with MFA. No long-lived access keys anywhere. **AWS Organizations is not used**: joining it upgrades a Free plan account to the Paid plan ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)) | [TM-18](05-threat-model.md#the-aws-account-and-the-pipeline) |
| M0-9 | A budget with an email alert when the forecast exceeds $1 | [NFR-11](02-requirements.md#non-functional-requirements) |

## M1: A first Lambda, by hand

A throwaway exercise in the console, deleted at the end. Nothing from it is kept.

| Item | Done when | Refs |
| --- | --- | --- |
| M1-1 | A function created, invoked from the console, and its logs read in CloudWatch | — |
| M1-2 | An HTTP API route calls the function, and `curl` gets its reply | — |
| M1-3 | Everything from M1 deleted, and the account shows no M1 resources left | — |

## M2: Terraform basics

| Item | Done when | Refs |
| --- | --- | --- |
| M2-1 | `infra/` layout as in ADR-0011: `bootstrap/` and `envs/dev/` | [ADR-0011](adr/0011-terraform-layout-and-state.md) |
| M2-2 | `bootstrap` creates the state bucket (versioning, encryption, public access blocked), and takes over the budget created by hand in M0-9 | [ADR-0011](adr/0011-terraform-layout-and-state.md), [TM-21](05-threat-model.md#the-aws-account-and-the-pipeline) |
| M2-3 | `envs/dev` uses the bucket as its backend. A first resource goes through plan, apply and destroy | [ADR-0011](adr/0011-terraform-layout-and-state.md) |
| M2-4 | The plan, apply and destroy commands are in the README | [NFR-13](02-requirements.md#non-functional-requirements) |

## M3: Capture path

The capture URL is the first public endpoint, so the **cost guardrails ship with it**, not later.

| Item | Done when | Refs |
| --- | --- | --- |
| M3-1 | The table in Terraform: single table, on-demand, TTL on `ttl`, the `byDelivery` index (keys only) | [04 key design](04-detailed-design.md#key-design) |
| M3-2 | Python project layout: a shared package, the `capture` handler, test setup, a dev-only script that creates a bin (the page API comes in M4) | [ADR-0014](adr/0014-lambda-function-per-job.md) |
| M3-3 | Find the bin by capture token. Unknown or expired: `404` | AP-1, [FR-6](02-requirements.md#capture--v01) |
| M3-4 | Counters for second, minute and day. Over a limit: `429` with `Retry-After` | AP-2, [FR-8](02-requirements.md#capture--v01), [04 rate limits](04-detailed-design.md#rate-limits-and-caps) |
| M3-5 | Store a request: detail first, then summary, recorded as FR-6 describes, with bodies cut at the maximum body size | AP-3, [FR-6, FR-7](02-requirements.md#capture--v01) |
| M3-6 | Sender detection, titles, and "retry of" labels from the delivery index | AP-4, [FR-15, FR-16, FR-34](02-requirements.md#inspector--v01) |
| M3-7 | Bin update and eviction over the request cap | AP-5–AP-7, [FR-4, FR-5](02-requirements.md#guest-bin--v01) |
| M3-8 | Errors as Problem Details. Storage errors and timeouts give `503`. SDK timeouts are set as in the timeouts table | [04 errors](04-detailed-design.md#error-responses), [04 timeouts](04-detailed-design.md#timeouts) |
| M3-9 | Structured logs with no headers, bodies or tokens | [NFR-9](02-requirements.md#non-functional-requirements), [ADR-0013](adr/0013-observability-cloudwatch.md) |
| M3-10 | `capture` deployed in Terraform: its own role, the HTTP API capture routes, the global capture ceiling, access logs without headers, IPv4 only | [ADR-0008](adr/0008-rate-limiting.md), [TM-4, TM-17](05-threat-model.md) |
| M3-11 | The spend fuse: `fuse`, its role, the two alarms and the alarm topic. A test trip shuts the routes, and a redeploy restores them | [ADR-0017](adr/0017-spend-fuse.md) |
| M3-12 | Warm and cold capture latency measured separately, and NFR-1 restated with the results | [R-2](07-risk-register.md#risks), [NFR-1](02-requirements.md#non-functional-requirements) |

## M4: Page API

| Item | Done when | Refs |
| --- | --- | --- |
| M4-1 | `POST /bins`: tokens, the creation transaction, the per-IP counter, the `Idempotency-Key` replay | AP-10, AP-11, [FR-1](02-requirements.md#guest-bin--v01) |
| M4-2 | The central view-token check (hash, constant-time compare, the same `404` for every failure), and `GET /bins/{binId}` restarting the idle timer | AP-12, AP-22, [NFR-7](02-requirements.md#non-functional-requirements) |
| M4-3 | List requests (the cursor carries only the sort key) and get one request | AP-13, AP-14, AP-17, [FR-12](02-requirements.md#inbox--v01) |
| M4-4 | Rename, delete one, delete all, delete the bin | AP-18–AP-21, AP-28, [FR-3](02-requirements.md#guest-bin--v01), [FR-13](02-requirements.md#inbox--v01), [FR-15](02-requirements.md#inspector--v01) |
| M4-5 | `POST /bins/{binId}/tickets` | AP-23, [ADR-0006](adr/0006-push-websocket-tickets.md) |
| M4-6 | Tests calling every route of one bin with another bin's token, expecting `404` | [TM-6](05-threat-model.md#tokens-and-access) |
| M4-7 | Responses checked against `api/openapi.yaml` in the tests | [04 API contract](04-detailed-design.md#api-contract) |
| M4-8 | `api` deployed in Terraform: its own role, the page routes, the per-route throttles, CORS | [Page API throttle](02-requirements.md#limits), [ADR-0014](adr/0014-lambda-function-per-job.md) |

## M5: Frontend

| Item | Done when | Refs |
| --- | --- | --- |
| M5-1 | React + TypeScript + Vite project, with its linter (ESLint), formatter (Prettier), type check and tests (Vitest), all run by the pre-commit hooks. API types generated from the OpenAPI contract. The terminal theme | [ADR-0003](adr/0003-frontend-react-spa.md), [FR-22](02-requirements.md#inspector--v01) |
| M5-2 | Bin lifecycle: created on first visit, kept across refreshes, the expired notice, the visibility notice | [FR-1–FR-4, FR-35](02-requirements.md#guest-bin--v01) |
| M5-3 | Inbox: the whole bin loaded, 50 shown at a time, unread marks, sorting and filtering in the browser | [FR-9–FR-12](02-requirements.md#inbox--v01) |
| M5-4 | Inspector: titles, badges, formatted body, header table, copy as `curl`. All captured content shown as text | [FR-15–FR-21, FR-34](02-requirements.md#inspector--v01), [NFR-17](02-requirements.md#non-functional-requirements) |
| M5-5 | Rename, delete, "New URL" | [FR-3](02-requirements.md#guest-bin--v01), [FR-13](02-requirements.md#inbox--v01), [FR-15](02-requirements.md#inspector--v01) |
| M5-6 | Keyboard use, contrast, and the 390-pixel-wide phone screen | [NFR-14–NFR-16](02-requirements.md#non-functional-requirements) |
| M5-7 | Site infrastructure in Terraform: S3 bucket, CloudFront with OAC, security headers including the CSP with `frame-ancestors 'none'`, and the site's address in the API's CORS. The built files uploaded by a deploy script | [ADR-0003](adr/0003-frontend-react-spa.md), [ADR-0020](adr/0020-site-deploy-and-csp.md), [NFR-17](02-requirements.md#non-functional-requirements), [TM-7](05-threat-model.md#tokens-and-access) |

## M6: Live push

| Item | Done when | Refs |
| --- | --- | --- |
| M6-1 | WebSocket API in Terraform: connect route to `push`, the ticket throttle, `push`'s role | [ADR-0006](adr/0006-push-websocket-tickets.md), [TM-15](05-threat-model.md#volume-and-cost) |
| M6-2 | `push`: consume the ticket, store the connection | AP-24, AP-25 |
| M6-3 | `capture` pushes summaries to the bin's connections in parallel within the push time limit, and deletes connections reported as gone | AP-8, AP-9, [ADR-0005](adr/0005-capture-path.md) |
| M6-4 | The page connects, reconnects with back-off and jitter after any close (no keep-alive), then re-lists the bin and merges by request ID | [ADR-0016](adr/0016-relist-on-reconnect.md), [04 reconnecting](04-detailed-design.md#reconnecting) |
| M6-5 | A test shows a captured request reaching an open page within the freshness target | [NFR-2](02-requirements.md#non-functional-requirements) |

## M7: CI/CD for dev

| Item | Done when | Refs |
| --- | --- | --- |
| M7-1 | OIDC trust and the plan and deploy roles, in `bootstrap` | [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md), [TM-19](05-threat-model.md#the-aws-account-and-the-pipeline) |
| M7-2 | Pull request workflow: the pre-commit hooks (formatters, linters, secret scan), tests, Terraform validate and plan. Forks get no AWS access. gitleaks scans the whole history; GitHub's secret scanning also runs, since the repository is public (ADR-0023) | [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md) |
| M7-3 | `main` workflow: build, apply to dev, smoke test | [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md), [NFR-13](02-requirements.md#non-functional-requirements) |
| M7-4 | `main` accepts changes only through pull requests with passing checks: a ruleset on the public repository | [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md), [ADR-0023](adr/0023-public-repository.md) |

## M8: Module and prod

| Item | Done when | Refs |
| --- | --- | --- |
| M8-1 | `modules/hookbox` extracted. `envs/dev` uses it, and its plan shows no changes | [ADR-0011](adr/0011-terraform-layout-and-state.md) |
| M8-2 | `envs/prod`. The first prod apply goes through the pipeline | [ADR-0011](adr/0011-terraform-layout-and-state.md), [NFR-13](02-requirements.md#non-functional-requirements) |
| M8-3 | Smoke test against prod | [ADR-0012](adr/0012-ci-cd-github-actions-oidc.md) |

## M9: Observability and v0.1 release

| Item | Done when | Refs |
| --- | --- | --- |
| M9-1 | Alarms for errors, latency and throttling per endpoint, alerting within 5 minutes, including errors in `fuse` itself (a fuse that fails to trip is otherwise silent) | [NFR-12](02-requirements.md#non-functional-requirements), [ADR-0013](adr/0013-observability-cloudwatch.md) |
| M9-2 | A dashboard, and log retention on every log group | [ADR-0013](adr/0013-observability-cloudwatch.md) |
| M9-3 | A runbook: what each alarm means and what to do, resetting the fuse (only once the hourly fuse alarm is back to OK; the daily one can stay in ALARM for up to 24 hours and re-arms by itself, and must not be forced to OK, which would trip the fuse again), rolling back, the common failures | [ADR-0017](adr/0017-spend-fuse.md) |
| M9-4 | v0.1 release: `CHANGELOG.md` updated, tag `v0.1.0`. ADR-0012's infrastructure scanning deferred and recorded | [ADR-0025](adr/0025-defer-infrastructure-scanning.md) |
