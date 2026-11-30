# ADR-0022: Automatic deploys stop when the plan would destroy anything

- **Status:** Accepted
- **Date:** 2026-11-30
- **Refines:** [ADR-0012](0012-ci-cd-github-actions-oidc.md)

## Context

[ADR-0012](0012-ci-cd-github-actions-oidc.md) deploys every merge to `main` automatically. The pull request shows a `terraform plan`, but that plan is for review: the deploy makes its own plan from `main` and AWS as they are at deploy time. Between review and merge, something else may have changed (another merge, a manual change in the console), so the applied plan can differ from the one reviewed.

Most differences are harmless. A plan that deletes or replaces a resource can lose data: replacing the DynamoDB table deletes every captured request, and replacing a bucket deletes its objects. When applying by hand, the maintainer reads the number of resources to destroy first.

## Decision drivers

- Merges deploy without a person watching ([NFR-13](../02-requirements.md#non-functional-requirements)).
- Data loss can't be undone by redeploying.
- Few moving parts.

## Options considered

1. **Apply a fresh plan.** Simple. A destroy no one reviewed is applied too.
2. **Apply the plan saved on the pull request.** Applies exactly what was reviewed. A saved plan holds every value in clear text, secrets included, so it would be stored as a CI artifact; it fails as stale whenever anything changed after it was made; and a squash merge produces a commit that never had a plan of its own.
3. **Apply a fresh plan, unless it would destroy anything.** If any resource would be deleted or replaced, the deploy stops before applying, and the run fails with the list of resources.

## Decision

**Option 3.** The deploy reads its plan as JSON (`terraform show -json`) and stops if any resource change includes `delete`, which also covers replacements. Nothing is applied, and the run's summary lists the resources. The maintainer reviews the plan and applies it by hand if the destroy is intended.

## Consequences

- **Good:** nothing is ever destroyed without a person looking first, wherever the change came from.
- **Good:** no plan file ever leaves the machine that made it.
- **Bad:** an intended destroy, such as removing a resource, needs a manual apply. Such changes are rare, and deserve the attention.
- **Bad:** until someone applies by hand, later merges stop at the same plan.

## Reversal trigger

If intended destroys become frequent enough that manual applies slow down normal work, consider an approval step in the pipeline instead.
