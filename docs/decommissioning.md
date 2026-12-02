# Decommissioning

> How to take Hookbox down completely, in an order that never leaves anything running or billable behind. Commands assume the repository root and `aws login`. Every step is safe to re-run.

**Tested on dev (2026-12-02):** `plan -destroy` and `apply` removed all 54 resources and nothing else; `gh workflow run main.yml` then rebuilt dev from the code (54 added), and both smoke tests passed. Prod was untouched.

**What's lost:** every bin and captured request in that environment. Hookbox keeps nothing permanent by design ([ADR-0007](adr/0007-expiry-ttl.md)), so there's nothing to export first.

## The order, and why

| Step | What | Why this order |
| --- | --- | --- |
| 1 | Stop automatic deploys | Otherwise the next merge to `main` rebuilds what you just removed |
| 2 | Destroy prod, then dev | Each environment's state lives in the state bucket, which must still exist |
| 3 | Remove GitHub's AWS settings | They point at roles that are about to disappear |
| 4 | Empty the state bucket, then destroy bootstrap | S3 refuses to delete a bucket that still holds files, including old versions |
| 5 | Check the bill | Confirms nothing is left running |

## 1. Stop automatic deploys

```sh
gh workflow disable main.yml
```

Pull requests still run their checks, but nothing deploys. `gh workflow enable main.yml` undoes it.

## 2. Destroy the environments

Prod first, then dev. This is a sanctioned manual change to prod ([NFR-13](02-requirements.md#non-functional-requirements)): the pipeline only builds.

```sh
terraform -chdir=infra/envs/prod init
terraform -chdir=infra/envs/prod plan -destroy -out=destroy.tfplan
terraform -chdir=infra/envs/prod apply destroy.tfplan
rm infra/envs/prod/destroy.tfplan
```

Read the plan before applying: it must say **0 to add, 0 to change**, and every resource name must start with `hookbox-prod-`. Then do the same with `infra/envs/dev` (`hookbox-dev-`).

- **CloudFront takes the longest:** Terraform first disables the distribution, waits until that has spread to every edge, then deletes it. That can take 15 minutes or more. If it fails with `DistributionNotDisabled`, run the apply again later.
- **The site bucket is emptied automatically** (`force_destroy`): its files are rebuilt on every deploy anyway.
- **The table, the log groups, the alarm topic and its email subscription** go with the environment.

## 3. Remove GitHub's AWS settings

```sh
gh variable delete AWS_PLAN_ROLE_ARN
gh variable delete AWS_DEPLOY_ROLE_ARN
gh secret delete ALERT_EMAIL
gh secret delete ALERT_EMAIL --app dependabot
```

The pull request workflow's plan job then fails, as there's nothing left to plan. If the repository stays up as a reference, archive it (`gh repo archive`), which makes it read-only and stops all workflows.

## 4. Destroy bootstrap

Bootstrap holds the state bucket, the budget, and CI's identity: the GitHub OIDC provider, the plan and deploy roles, and the permissions boundary ([ADR-0021](adr/0021-ci-role-permissions.md)).

**Empty the state bucket first.** It's versioned, so every past state is still stored, and S3 refuses to delete a bucket that isn't empty. Use the console's **Empty** button, which removes every version too: S3 → the `hookbox-tfstate-…` bucket (`terraform -chdir=infra/bootstrap output -raw state_bucket`) → **Empty**. Then:

```sh
terraform -chdir=infra/bootstrap plan -destroy -out=destroy.tfplan
terraform -chdir=infra/bootstrap apply destroy.tfplan
rm infra/bootstrap/destroy.tfplan
```

Bootstrap's own state is the local file `infra/bootstrap/terraform.tfstate`: after the destroy it describes nothing and can be deleted.

**This also deletes the $1 budget.** If the AWS account stays open for other uses, keep an alert by creating a budget again in the Billing console.

## 5. Check the bill

- **Billing → Bills:** the current month's charges by service. After a full teardown, the next day's usage should be $0 for every Hookbox service (Lambda, API Gateway, DynamoDB, S3, CloudFront, CloudWatch, SNS).
- **Billing → Cost Explorer**, grouped by service, the next day: costs appear with a delay of up to 24 hours.
- **What Terraform doesn't manage stays:** the AWS account itself, its root user, and the day-to-day IAM user ([docs/aws-account.md](aws-account.md)). They cost nothing. Close the account only if nothing else uses it.

## Rebuilding

Everything above can be rebuilt from the code: apply bootstrap by hand (see the README), set GitHub's variables and secrets again, re-enable the workflow, and run it (`gh workflow run main.yml`). The new environments get new addresses, and each alarm topic's email subscription has to be confirmed again.
