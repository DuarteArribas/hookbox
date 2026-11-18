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
- **Use:** only for tasks that need root. Day-to-day work uses a separate identity.
- **Recovery:** if the passkey is lost, AWS recovers root access through the root email address and the contact phone number, so both must stay current.
