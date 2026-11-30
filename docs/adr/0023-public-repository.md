# ADR-0023: Make the repository public

- **Status:** Accepted
- **Date:** 2026-11-30

## Context

`main` must accept changes only through pull requests whose checks pass ([ADR-0012](0012-ci-cd-github-actions-oidc.md), backlog M7-4). The repository was private, on GitHub's free plan. GitHub refuses both branch protection and rulesets there ("Upgrade to GitHub Pro or make this repository public"), so the only guard was the maintainer's local Git hooks, which `git push --no-verify` skips. GitHub's own secret scanning wasn't available either.

Before deciding, the whole history (68 commits) was searched for private files (state, variable files, environment files, plans, private notes), email addresses, the AWS account ID and private context. None were found.

## Decision drivers

- Changes reach `main`, and so AWS, only through reviewed pull requests with passing checks.
- Running cost about $0/month.
- Secrets must never reach the repository.

## Options considered

1. **Stay private and accept the limit:** local hooks and habit, written down.
2. **Make the repository public:** rulesets and secret scanning become available at no cost.
3. **GitHub Pro:** full protection in a private repository, for a monthly fee.
4. **Stay private, and make the deploy check its commit:** `main.yml` refuses to deploy a commit that didn't come from a merged pull request with passing checks. It can't stop the push itself.

## Decision

**Option 2.** The repository is public, with:

- **A ruleset on `main`**, with no one exempt: changes only through pull requests, merged by squash; the `checks` and `terraform plan (dev)` jobs must pass; no force-pushes; no deletion. No approvals are required, because GitHub doesn't let an author approve their own pull request.
- **GitHub secret scanning and push protection**, which scan the whole history and refuse pushes that contain known secret formats.
- **CI's gitleaks scan covering the whole history** on every pull request, not only the pull request's commits.
- **Approval required for first-time contributors' workflow runs** (GitHub's default for public repositories).

## Consequences

- **Good:** GitHub itself enforces the pull request flow, the required checks and the secret scans.
- **Good:** GitHub Actions minutes are free for public repositories.
- **Bad:** the code, the history and the CI logs are public. The logs show the AWS account ID (inside role ARNs), the API and site addresses and the bucket names. None of them are secrets, and the site and API were already public on the internet, behind throttles and the spend fuse.
- **Bad:** anyone can fork the repository and open pull requests. Fork pull requests get no AWS access and no secrets ([ADR-0021](0021-ci-role-permissions.md)), and their first runs wait for the maintainer's approval.
- **Bad:** publishing can't be fully undone: anything cloned or archived while public stays out there.

## Reversal trigger

If a public detail is ever used against Hookbox in a way the throttles and the spend fuse don't contain, or if something private is found in the history.
