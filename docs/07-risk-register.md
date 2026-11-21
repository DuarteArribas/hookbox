# 07: Risk register

> **Phase:** 5, Security and risk · **Status:** Approved (2026-11-18) · **Last updated:** 2026-11-18
> Deliberate attacks are in the [threat model](05-threat-model.md). This register covers everything else that could hurt the project.

## Conventions

- Risks are numbered **R-n** and follow the same stable-ID rules as requirements: never renumbered or reused.
- **Likelihood** and **impact** are `low`, `medium` or `high`, as judged today.
- **Response:**
  - `accept`: live with it.
  - `mitigate`: reduce the likelihood or the impact.
  - `avoid`: change the plan so it can't happen.
- **Trigger:** what tells us the risk is happening, so it gets reviewed.

## Risks

| ID | Risk | Likelihood | Impact | Response | Trigger |
| --- | --- | --- | --- | --- | --- |
| R-1 | AWS changes a price or a Free plan rule, so Hookbox no longer fits its cost target | low | medium | `accept`. Everything is created and destroyed by Terraform ([NFR-13](02-requirements.md#non-functional-requirements)), so Hookbox can be shut down cleanly | A price change notice, or the billing alert ([NFR-11](02-requirements.md#non-functional-requirements)) |
| R-2 | Cold starts push capture latency over [NFR-1](02-requirements.md#non-functional-requirements). At the expected traffic, most captures arrive after the function has gone idle | high | low | `accept`. Senders wait seconds, not milliseconds ([04 sender behaviour](04-detailed-design.md#sender-behaviour)). Measured in M3-12: warm p95 162 ms, cold p95 2,473 ms. NFR-1 restated, cold starts accepted ([ADR-0019](adr/0019-accept-cold-starts.md)) | Measured p95 ([ADR-0002](adr/0002-serverless-architecture.md) reversal trigger) |
| R-3 | The AWS Free plan ends (six months after the account is created, or earlier if the credits run out), and the account closes ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)) | high | high | `accept`. Hookbox runs on the Free plan only and ends when the plan ends. The six months start when the account is created, so the account was created only when implementation started (milestone M0, 2026-11-18): the plan ends on **2027-05-18**. The spend fuse keeps an attack from using up the credits early ([ADR-0017](adr/0017-spend-fuse.md)) | The plan's end date and credits, from `aws freetier get-account-plan-state` ([aws-account.md](aws-account.md#check-the-plan)) |
| R-4 | ~~AWS restricts the account because content sent to public bins is reported as abuse~~ Withdrawn | — | — | — | — |
| R-5 | Local-only files (notes, editor settings, credentials) committed by mistake | medium | medium | `mitigate`. `.gitignore`, a review of `git status` before every commit, and a secret scan before commits (Phase 7) | A file that shouldn't be there appears in `git status` or in the history |
| R-6 | Terraform state lost or corrupted | low | medium | `mitigate`. Versioned, encrypted S3 bucket ([ADR-0011](adr/0011-terraform-layout-and-state.md)) | A failed plan or apply that mentions the state |
| R-7 | A dependency is abandoned or ships a breaking change | medium | low | `mitigate`. Few dependencies, lock files, dependency alerts ([TM-20](05-threat-model.md#the-aws-account-and-the-pipeline)) | A dependency alert, or a failing build after an update |
| R-8 | GitHub or Stripe change their headers or payloads | medium | low | `accept`. Only sender detection and the "retry of" label ([FR-34](02-requirements.md#inspector--v01)) depend on them, and both fail harmlessly | Requests from a known sender stop being recognised |
| R-9 | An outage in us-east-1 | low | medium | `accept` ([ADR-0010](adr/0010-region-us-east-1.md)). Senders retry or redeliver | AWS Health Dashboard |
| R-10 | The spend fuse trips, from an attack or a mistake, and Hookbox stays down until the operator notices | medium | medium | `accept` ([ADR-0017](adr/0017-spend-fuse.md)). The operator is notified by email | The fuse notification |
| R-11 | Scope grows (v0.2 features, extra polish) and v0.1 never ships | medium | high | `avoid`. v0.1 scope is fixed in the [vision](01-vision.md). Any addition needs a requirement or an ADR first | Work starts on anything not in v0.1's requirements |
