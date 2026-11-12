# ADR-0012: CI/CD with GitHub Actions, OIDC and separate plan/deploy roles

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Production changes go only through the CI/CD pipeline ([NFR-13](../02-requirements.md#non-functional-requirements)), with no long-lived cloud credentials ([vision](../01-vision.md#engineering-goals)). There are two environments, `dev` and `prod`, in one AWS account, plus a bootstrap configuration that creates CI's identity in AWS ([ADR-0011](0011-terraform-layout-and-state.md)). The code is hosted on GitHub.

## Decision drivers

- No stored long-lived credentials.
- Least privilege: proposed changes (pull requests) must not be able to change AWS.
- Small, frequent, automatically verified changes.

## Options considered

**Authentication:**

1. Long-lived AWS access keys stored as GitHub secrets.
2. **OIDC:** GitHub issues a signed identity token per workflow run, and AWS exchanges it for temporary credentials when the token's repository and branch match the role's conditions.

**Roles:**

1. One CI role for everything.
2. A read-only **plan** role and a separate **deploy** role.

**Promotion to production:**

1. **Continuous deployment:** every merge to `main` deploys `dev`, verifies it, then deploys `prod`.
2. Manual approval before `prod`.
3. Release tags: `prod` deploys only when a version tag is pushed.

## Decision

**GitHub Actions with OIDC, two roles, continuous deployment.**

**Roles** (created by the bootstrap configuration):

- **Plan role:** read-only access to the AWS resources and the Terraform state. It may be assumed by workflows for pull requests in this repository.
- **Deploy role:** permissions to apply changes. AWS only issues it when GitHub's token says the workflow runs on the `main` branch of this repository.
- Pull requests from forks get no AWS access.

**Pipeline:**

| Trigger | Steps |
| --- | --- |
| Pull request | Lint and format checks, unit tests, Terraform format/validate, infrastructure scanning, `terraform plan` for `dev` and `prod` (plan role) |
| Merge to `main` | Build, `terraform apply` to `dev` (deploy role), **smoke test** on `dev`: capture a request and read it back through the API. Only if it passes: `terraform apply` to `prod`, then a smoke test on `prod` |

- Only one deployment runs at a time (a concurrency group), on top of Terraform's state locking.
- **Rollback** means reverting the commit. The pipeline redeploys the previous version.
- Version numbers ([Semantic Versioning](https://semver.org/)) label commits on `main` and the changelog. They don't trigger deployments.

## Consequences

- **Good:** no secret to leak or rotate. Credentials expire within the hour and only work for this repository and branch.
- **Good:** a pull request can't change AWS, whatever its code does.
- **Good:** every change reaches production small and verified.
- **Bad:** a bug the smoke test doesn't cover reaches production automatically.
- **Bad:** the plan role isn't purely read-only. Terraform's state locking writes a lock file next to the state, so the plan role needs write access to that lock file only.

## Reversal trigger

If an automatically deployed change causes a production incident that a manual check would have caught: add manual approval or release tags before `prod`.
