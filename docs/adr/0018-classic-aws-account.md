# ADR-0018: A classic AWS account, created with "Sign up for AWS (advanced)"

- **Status:** Accepted
- **Date:** 2026-11-18

## Context

AWS offers two kinds of account at sign-up ([AWS docs](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html)):

- **Sign up for AWS (new):** sign-in with an AWS Builder ID (which can use a Google, GitHub, Apple or Amazon login), no root user, and resources in a "project" account inside an AWS Organization that AWS manages, with service control policies AWS manages. The Region is assigned from the contact country (`us-east-2`, `eu-north-1` or `ap-southeast-2`) and can't be changed ([AWS docs](https://docs.aws.amazon.com/accounts/latest/reference/project-regions.html)). IAM users can be used for programmatic access only.
- **Sign up for AWS (advanced):** the classic account, with a root user, every Region, full control of IAM, and the choice of the Free or Paid plan during sign-up ([AWS docs](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html)).

Both offer the Free plan, and every service Hookbox uses is available with both. An account can't be converted from one kind to the other.

## Decision drivers

- **[ADR-0010](0010-region-us-east-1.md):** resources live in `us-east-1`.
- **[TM-18](../05-threat-model.md#the-aws-account-and-the-pipeline):** a protected root user, a separate day-to-day identity, no long-lived access keys.
- **[ADR-0011](0011-terraform-layout-and-state.md), [ADR-0012](0012-ci-cd-github-actions-oidc.md):** Terraform and GitHub Actions need IAM roles and an OIDC provider that Hookbox controls.
- **[R-3](../07-risk-register.md#risks):** the account stays on the Free plan, which ends if the account joins AWS Organizations.

## Options considered

1. **Sign up for AWS (new).** No root user to protect, and sign-in with an existing login. Rejected: the Region can't be `us-east-1`, the account sits in an Organization whose policies Hookbox can't see or change, and its access model differs from the one TM-18 and ADR-0012 assume.
2. **Sign up for AWS (advanced).** A root user to protect, and the access model the design already assumes.

## Decision

**Option 2.** The account is a classic AWS account on the Free plan, created with "Sign up for AWS (advanced)". It doesn't join AWS Organizations. Setup and checks are in [docs/aws-account.md](../aws-account.md).

## Consequences

- **Good:** `us-east-1`, IAM and OIDC work as designed, with no policies outside Hookbox's control.
- **Good:** the account model is the common one, documented by AWS, Terraform and most guides.
- **Bad:** the root user must be protected (MFA, no access keys) and kept out of daily use.
- **Bad:** single sign-on with an existing Google or GitHub login isn't available.

## Reversal trigger

None while the account exists: the kind of account is fixed at sign-up. A replacement account would be a new decision.
