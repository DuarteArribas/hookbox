# AWS account

How Hookbox's AWS account is set up, and how to check it. No account IDs, email addresses or other identifying details are recorded here.

## The account

- **Kind:** a classic AWS account, created with "Sign up for AWS (advanced)" ([ADR-0018](adr/0018-classic-aws-account.md)).
- **Plan:** the Free plan. It ends on **2027-05-18**, or earlier if the credits run out, and the account then closes ([R-3](07-risk-register.md#risks)). Never upgrade the plan, and never join AWS Organizations or set up AWS Control Tower: either one moves the account to the Paid plan ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)).
- **Support plan:** Basic (free).
- **Region:** `us-east-1` ([ADR-0010](adr/0010-region-us-east-1.md)). The console creates resources in the Region selected at the top right, so check it says N. Virginia before creating anything by hand.

### Check the plan

From AWS CloudShell, or any shell with AWS credentials:

```sh
aws freetier get-account-plan-state
```

Expect `"accountPlanType": "FREE"` and `"accountPlanStatus": "ACTIVE"`. The output also shows the remaining credits and the end date. Don't run `aws freetier upgrade-account-plan`.

### Check the services

Every service Hookbox uses must be available on the Free plan. One read-only call per service is enough: each line should print `OK`.

```sh
for c in "lambda list-functions" "apigatewayv2 get-apis" "dynamodb list-tables" "s3api list-buckets" "cloudfront list-distributions" "cloudwatch describe-alarms" "logs describe-log-groups" "ssm describe-parameters" "sns list-topics" "iam list-open-id-connect-providers" "sts get-caller-identity"; do
  if out=$(aws $c --region us-east-1 2>&1 >/dev/null); then echo "OK    $c"; else echo "FAIL  $c -> $out"; fi
done
ACCT=$(aws sts get-caller-identity --query Account --output text)
if out=$(aws budgets describe-budgets --account-id "$ACCT" 2>&1 >/dev/null); then echo "OK    budgets describe-budgets"; else echo "FAIL  budgets describe-budgets -> $out"; fi
```

All twelve returned `OK` on 2026-11-18. The check shows each service can be reached; a feature the Free plan doesn't allow would show up as an error when Terraform creates it.

## Root user

- **MFA:** a passkey ([TM-18](05-threat-model.md#the-aws-account-and-the-pipeline)). Root sign-in needs the password and the passkey.
- **No access keys.**
- **Use:** only for tasks that need root. Day-to-day work uses the IAM user below.
- **Recovery:** if the passkey is lost, AWS recovers root access through the root email address and the contact phone number, so both must stay current.

## Day-to-day identity

- **An IAM user** in the group `admins`, which has the AWS managed policy `AdministratorAccess`. It signs in to the console with a password and a passkey (MFA), through the account's sign-in URL, which uses an account alias.
- **No access keys**, for this user or root. IAM Identity Center isn't used: it needs AWS Organizations, which would end the Free plan.
- **Billing access:** "IAM user and role access to Billing information" is activated, so the IAM user can see billing and create budgets without root.

### AWS CLI

The CLI uses short-term credentials from the console sign-in, never access keys ([AWS docs](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html)). It needs AWS CLI 2.32.0 or later.

```sh
aws login
```

Sign in as the IAM user in the browser window that opens. The credentials last 15 minutes and are refreshed automatically for up to 12 hours; after that, run `aws login` again. `aws logout` ends the session.

### Check the identities

```sh
aws sts get-caller-identity
aws iam get-account-summary --query 'SummaryMap.[AccountMFAEnabled,AccountAccessKeysPresent]'
```

- The first shows `user/<name>`: the CLI acts as the IAM user, not root.
- The second prints `[1, 0]`: root has MFA, and root has no access keys.
- `~/.aws/` has no `credentials` file.

All passed on 2026-11-18.

## Budget

The billing alert ([NFR-11](02-requirements.md#non-functional-requirements)) is an AWS Budgets budget, the last layer after the spend fuse ([ADR-0017](adr/0017-spend-fuse.md)). It alerts and never stops anything.

| Setting | Value |
| --- | --- |
| Name | `hookbox-monthly` |
| Type, period | Cost, monthly |
| Limit | $1 |
| Credits | Excluded (`IncludeCredit: false`) |
| Alerts, by email | Forecasted cost over 100% of the limit, and actual cost over 100% |

**Credits must be excluded.** On the Free plan, credits pay for all usage, so a budget that counts them sees $0 and never alerts. Without credits, the budget watches the cost of real usage, which is also how fast the credits are being spent. The actual-cost alert also covers the first weeks, before AWS has enough history to forecast.

### Check the budget

```sh
aws budgets describe-budgets --account-id "$(aws sts get-caller-identity --query Account --output text)" --query 'Budgets[].{name:BudgetName,limit:BudgetLimit.Amount,includeCredit:CostTypes.IncludeCredit}'
aws budgets describe-notifications-for-budget --account-id "$(aws sts get-caller-identity --query Account --output text)" --budget-name hookbox-monthly --query 'Notifications[].[NotificationType,Threshold]'
```

Expect `hookbox-monthly`, a limit of `1.0`, `includeCredit: false`, and the notifications `ACTUAL 100` and `FORECASTED 100`. Created and checked on 2026-11-18, with the AWS CLI as the IAM user. Since milestone M2 it's managed by Terraform, in [`infra/bootstrap/budget.tf`](../infra/bootstrap/budget.tf) ([NFR-13](02-requirements.md#non-functional-requirements)); the alert email comes from the git-ignored `terraform.tfvars`.
