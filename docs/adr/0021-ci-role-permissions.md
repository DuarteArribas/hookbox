# ADR-0021: What the CI roles may do

- **Status:** Accepted
- **Date:** 2026-11-25
- **Refines:** [ADR-0012](0012-ci-cd-github-actions-oidc.md)

## Context

[ADR-0012](0012-ci-cd-github-actions-oidc.md) gives GitHub Actions two AWS roles through OIDC: a **plan** role for pull requests and a **deploy** role for `main`. It doesn't say what each may do.

These roles are used by whatever code runs in CI, not only Hookbox's own: every dependency that `npm ci` and `uv sync` install (including install scripts), every third-party action, and Dependabot's weekly updates. GitHub treats Dependabot's pull requests like ones from forks, but lets a workflow raise their permissions, so they can reach the plan role. A compromised dependency ([TM-20](../05-threat-model.md#the-aws-account-and-the-pipeline)) runs with the role's permissions. So the question for each role is: what could malicious code do with it for a few minutes?

Hookbox's Terraform creates IAM roles for its functions. A role allowed to create roles and attach policies can create an administrator role, so unrestricted role creation is the same as administrator access.

## Decision drivers

- Captured requests are other people's data and may contain their secrets ([TM-9](../05-threat-model.md#captured-data)).
- An account takeover, or resources started for an attacker such as crypto-mining, must not follow from one compromised dependency ([TM-18, TM-19](../05-threat-model.md#the-aws-account-and-the-pipeline)).
- `terraform plan` and `apply` must keep working as resources are added, without constant permission fixes.

## Options considered

**Plan role:**

1. AWS's managed `ReadOnlyAccess`. It also reads data: DynamoDB items, log events and S3 objects.
2. `ReadOnlyAccess` plus an explicit deny on data reads, keeping access to the Terraform state.
3. A hand-written list of what `terraform plan` needs. Tightest, but it breaks with each new resource type.

**Deploy role:**

1. `AdministratorAccess`.
2. Full access to the services Hookbox uses, and IAM limited to Hookbox's function roles, which must carry a **permissions boundary**.
3. A hand-curated minimal list. Tightest, but costly to maintain.

## Decision

**Option 2 for both.**

**Plan role** (`hookbox-ci-plan`): `ReadOnlyAccess`, plus:

- reading the state bucket, and writing only its lock files (`*.tflock`);
- an explicit **deny** on DynamoDB item reads (`GetItem`, `Query`, `Scan` and similar), log contents (`GetLogEvents`, `FilterLogEvents`, Logs Insights queries), parameters and secrets, and S3 objects other than the state.

It sees how everything is configured, never what it contains.

**Deploy role** (`hookbox-ci-deploy`):

- Full access to Lambda, API Gateway, DynamoDB, S3, CloudFront, SNS, CloudWatch and CloudWatch Logs. Nothing else: no EC2, no IAM users.
- IAM only on roles named `hookbox-dev-*` and `hookbox-prod-*`. It may create them and change their policies **only if they carry the boundary `hookbox-app-boundary`**, and pass them only to Lambda.
- It can't remove a boundary, edit the boundary policy, or change who may assume a role (`UpdateAssumeRolePolicy`). Those changes are applied by hand.

**The boundary** (`hookbox-app-boundary`) allows only what the functions use: DynamoDB, CloudWatch Logs, sending to WebSocket connections, and reading and changing API Gateway stages (the fuse). Whatever policies a function role is given, it can never do more.

The OIDC trust conditions name the exact repository and trigger with `StringEquals`, never a wildcard: GitHub's identity provider is shared by every repository on GitHub.

## Consequences

- **Good:** code running in a pull request can't read captured requests or logs.
- **Good:** code running on `main` can damage Hookbox's own resources, which `terraform apply` restores, but can't take over the account, create users or long-lived keys, or start services Hookbox doesn't use.
- **Bad:** the deploy role can still read and delete Hookbox's data, and can create a bounded role trusted by anyone. Any role that deploys Hookbox needs most of this.
- **Bad:** a new AWS service, or a function needing a new permission, means a bootstrap change, applied by hand, before the deploy that uses it.
- **Bad:** the function roles now carry the boundary, so bootstrap must be applied before an environment.

## Reversal trigger

If a deploy fails for lack of a permission more than occasionally, review whether the service list or the boundary is too narrow. If more people gain write access to `main`, review the deploy role again.
