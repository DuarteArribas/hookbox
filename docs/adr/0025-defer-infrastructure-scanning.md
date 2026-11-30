# ADR-0025: Defer infrastructure security scanning

- **Status:** Accepted
- **Date:** 2026-11-30
- **Refines:** [ADR-0012](0012-ci-cd-github-actions-oidc.md)

## Context

[ADR-0012](0012-ci-cd-github-actions-oidc.md) lists "infrastructure scanning" among the pull request checks: a security scanner that reads the Terraform code and flags risky settings, such as a public bucket, missing encryption or a wildcard in an IAM policy. The pull request workflow runs TFLint, which checks that the code is correct and that AWS values are valid, but not security posture.

Before the v0.1.0 release, that promise was either delivered or recorded as deferred.

## Decision drivers

- Security mistakes in infrastructure code are caught before they reach AWS.
- Few moving parts, and every new tool is another supply-chain dependency ([TM-20](../05-threat-model.md#the-aws-account-and-the-pipeline)).
- Findings should be real problems, not deliberate choices flagged again on every pull request.

## Options considered

1. **Checkov**, run in the `checks` job. Hundreds of checks. Many would flag choices made on purpose and recorded in ADRs (no S3 access logs, no point-in-time recovery, no customer-managed KMS keys, functions outside a VPC), each needing a skip with a written reason.
2. **Trivy** (`trivy config`), a downloaded binary checked against its checksum. Similar coverage, and the same skip work.
3. **No scanner for now**, recorded here.

## Decision

**Option 3.** For v0.1.0, the risks a scanner targets are covered by:

- **least-privilege roles**, and a permissions boundary that caps every role the pipeline creates ([ADR-0021](0021-ci-role-permissions.md));
- **a reviewed `terraform plan`** for dev and prod on every pull request, required before merging ([ADR-0023](0023-public-repository.md));
- **the destroy guard** on every deploy ([ADR-0022](0022-deploys-stop-on-destroy.md));
- **secret scanning:** gitleaks over the whole history, GitHub's secret scanning and push protection;
- **the deliberate trade-offs** a scanner would flag, already recorded in ADRs.

## Consequences

- **Good:** no new tool or dependency, and no list of skipped checks to maintain.
- **Bad:** a risky setting in a future change, such as an accidentally public bucket or a wildcard in a policy, is caught only if the plan review notices it.
- **Bad:** ADR-0012's pull request checks are narrower than it describes.

## Reversal trigger

When a second person gets write access to the repository, when infrastructure changes stop being reviewed one plan at a time, or when the infrastructure grows beyond one module: add Checkov or Trivy, with each skipped check linked to the ADR that justifies it.
