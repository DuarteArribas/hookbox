# Retrospective: v0.1.0

> Looking back on building Hookbox from the first idea to the v0.1.0 release (2026-11-30). Written 2026-12-02.

## Where it ended

- **Delivered:** the whole v0.1 scope. A guest bin with a private capture URL; the inbox, with sorting, filters and unread marks; the inspector, with formatted bodies, headers and "copy as curl"; renaming and deleting; and live updates within the freshness target (p95 859 ms, measured).
- **Running:** dev and prod on AWS, deployed by the pipeline on every merge, with alarms, dashboards and a runbook.
- **Cost:** $0.01 of usage in the month everything was built, and $0.00 idle since ([06](06-cost-estimate.md#measured)).
- **Rebuildable:** a whole environment was torn down and rebuilt from the code by the pipeline alone ([decommissioning](decommissioning.md)). A new AWS account needs bootstrap applied once, its state bucket's name in each environment's `backend.tf`, and GitHub's variables and secrets set.
- **Recorded:** 25 ADRs, 46 merged pull requests, 73 Python and 93 frontend tests.

## What went well

- **The main features work, at no cost.** Serverless and pay-per-use kept the bill at cents: nothing runs while nobody uses it, and the spend fuse caps what an abuser could cost.
- **Everything is code.** Infrastructure, pipeline and checks live in the repository, so rebuilding is a short, documented procedure rather than a memory exercise.
- **Decisions are traceable.** Each design choice has an ADR with the options that were weighed, so "why is it like this?" has an answer, including for trade-offs accepted on purpose.
- **Measuring and first runs caught real problems early,** before users could:
  - the freshness measurement found that about 1 push in 6 was lost, throttled by a limit sized for something else;
  - the first CI run found provider checksums recorded for one platform only, and an identity-token format different from the documented example;
  - running the smoke test by hand before relying on it found it sent an invalid request.
- **Layered safety.** No stored cloud keys; CI roles that can't escalate; a deploy that stops before destroying anything; text-only rendering plus a strict Content-Security-Policy; a protected `main` with required checks and secret scanning.
- **A risky refactor went cleanly.** Moving 45 resources into a module used `moved` blocks: the plan showed 0 to add, change or destroy, and AWS was never touched.

## What didn't go well

- **The scope started too big.** Several features looked worth having early on and were dropped once their real cost was clear: user accounts (eight requirements, withdrawn in [ADR-0015](adr/0015-guest-only-no-accounts.md)), a light theme, and a keep-alive for live connections. Designing them first cost effort that a smaller starting scope would have saved.
- **The design phase was long** for a project this size. It paid for itself in places (the cost model shaped the key design, and the threat model shaped the CSP and the spend fuse), but part of it went into the features that were later dropped.
- **Guessing before reading the evidence.** When pushes went missing, a retry was added on a theory (stale connections). The next measurement disproved it; the logs then named the real cause in one query, and the retry was removed. The logs should have come first.
- **Trusting examples over the real system.** The identity-token format, the account-wide role WebSocket access logs need, and which API Gateway limit applies to pushes all differed from what the documentation suggested. Each surfaced as a failed apply or a failed run.
- **Docs drifted between changes.** A README teardown step stopped being true once CI deployed automatically, and a backlog item described a fuse-reset step that would have re-tripped the fuse. Both were caught, but late.

## What we'd change

- **Start with the smallest useful scope.** Write the cool-but-optional features down as "later", and design them only when they're next.
- **Read the logs and metrics before forming a theory,** and give every failure path a structured log line with its reason from the start.
- **Ask the system, not the example:** query the real configuration (an identity-token format, a service's metric definitions) before writing code against it.
- **Measure as soon as a feature works end to end,** not at the end of the milestone.
- **Check the docs a change affects in every pull request.** The pull request checklist now asks for it.

## Accepted limits, and what would change them

| Limit | Decided in | Revisit when |
| --- | --- | --- |
| No keep-alive: about 300 quiet pages can stay connected at once | [04 reconnecting](04-detailed-design.md#reconnecting) | traffic approaches that |
| Alerts name the API, not the failing function | [ADR-0024](adr/0024-lean-alarms.md) | an incident takes too long to locate |
| No infrastructure security scanner | [ADR-0025](adr/0025-defer-infrastructure-scanning.md) | a second maintainer, or plans no longer reviewed one by one |
| Test coverage isn't measured | — | the code grows, or a regression slips past the tests |
| Dev and prod share one AWS account | [ADR-0011](adr/0011-terraform-layout-and-state.md) | prod needs stronger isolation |
| The site uses CloudFront's own address and default certificate | [ADR-0020](adr/0020-site-deploy-and-csp.md) | a custom domain, which would also allow a same-site API |

## Next

v0.2's power tools, from the [vision](01-vision.md): verifying webhook signatures (HMAC), and custom responses to test how senders retry.
