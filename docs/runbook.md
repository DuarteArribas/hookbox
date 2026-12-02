# Runbook

> What to do when an alarm fires or something fails. Commands assume the repository root, `aws login`, and `prod` unless stated; replace it with `dev` where needed.

## Where to look

| What | How |
| --- | --- |
| **Dashboard** | `terraform -chdir=infra/envs/prod output -raw dashboard_url`: alarms, API errors and latency, each function's errors and duration, live connections, the table |
| **Alarm emails** | sent to `alert_email` when an alarm starts and when it clears. Nothing arrives if the subscription is unconfirmed (see [Alarm emails don't arrive](#alarm-emails-dont-arrive)) |
| **Function logs** | CloudWatch → Logs Insights, log group `/aws/lambda/hookbox-prod-<function>` (`capture`, `api`, `push`, `fuse`). One JSON line per event; never headers, bodies or tokens |
| **API access logs** | `/aws/apigateway/hookbox-prod-http`: one line per HTTP request (route, status, latency, IP) |
| **Deploys** | GitHub → Actions → `main` (deploys) and `pull request` (checks and plans) |

Useful Logs Insights queries (paste into the query box, pick the log group, set the time range):

```text
filter event = "capture" | stats count(*) by status
```

```text
filter status >= 500 | fields @timestamp, event, status, error | sort @timestamp desc | limit 50
```

```text
filter event = "push_failed" | stats count(*) by error
```

```text
filter status = 429 | stats count(*) by binId | sort count(*) desc | limit 10
```

## Alarms

Prod has six alarms ([ADR-0024](adr/0024-lean-alarms.md)); both environments have the spend fuse's two ([ADR-0017](adr/0017-spend-fuse.md)). An alarm is judged on one-minute datapoints over the last five minutes, and treats no traffic as fine.

### `http-5xx`: the HTTP API answers with server errors

Capture and the page API share this API.

1. Dashboard → **Functions: errors**: which function is failing (`capture` or `api`).
2. That function's logs, with the second query above. The `error` field names the cause.
3. Usual causes:
   - **`503` with an AWS error code** (for example `ProvisionedThroughputExceededException`): the table refused or timed out. Check **Table** on the dashboard and the `dynamodb-write-throttles` alarm.
   - **`500`**: an unexpected error in the code. If it started with a deploy, [roll back](#rolling-back).

### `http-4xx-surge`: a surge of client errors

Usually a flood: throttled requests (`429`), unknown capture URLs (`404`), or bin creation over its per-IP limit.

1. Dashboard → **HTTP API**: is `requests` up too? A surge of `429`s means the throttles are doing their job.
2. The fourth query above: is one bin the target?
3. No action is needed while the throttles hold. If table write units climb, the spend fuse trips by itself (see [`fuse-hour` and `fuse-day`](#fuse-hour-and-fuse-day-the-spend-fuse-tripped)).

### `ws-execution-errors`: the WebSocket API can't run `push`

Pages can't open live connections; they keep retrying, and the inbox still works with **refresh**.

1. `push`'s logs: errors or timeouts.
2. If it started with a deploy, [roll back](#rolling-back). An `AccessDenied` points to `push`'s role or the permissions boundary ([ADR-0021](adr/0021-ci-role-permissions.md)).

### `fuse-errors`: the spend fuse itself failed

**Treat as urgent:** a fuse that fails doesn't stop the spending.

1. `fuse`'s logs: the error, typically `AccessDenied` on API Gateway stages.
2. Check both fuse alarms (command in [Resetting the fuse](#resetting-the-fuse)). If either is in `ALARM`, the routes may still be open: shut them by hand by running the fuse yourself:

   ```sh
   aws lambda invoke --function-name hookbox-prod-fuse --cli-binary-format raw-in-base64-out --payload '{"Records":[{"Sns":{"Message":"{\"AlarmName\":\"hookbox-prod-fuse-hour\",\"NewStateValue\":\"ALARM\"}"}}]}' /dev/null
   ```

   If that fails too, set the throttles to zero in the console: API Gateway → `hookbox-prod-http` and `hookbox-prod-ws` → Stages → Throttling.
3. Fix the cause through a pull request; the next deploy also restores the throttles.

### `capture-latency`: capture's p95 is above 3 seconds

Cold starts alone (about 2.5 s at p95, [ADR-0019](adr/0019-accept-cold-starts.md)) don't fire it.

1. Dashboard → **Functions: duration p95** and **Table**: slow table calls or throttling?
2. If it started with a deploy, [roll back](#rolling-back).

### `dynamodb-write-throttles`: the table refuses writes

On-demand tables throttle only on a hot partition (one bin written very fast) or the account's limits. Captures may answer `503`, and senders retry.

1. The fourth query above: one bin flooding? Its per-bin limits should stop it within seconds.
2. Dashboard → **Table**: write units climbing toward the fuse's threshold?

### `fuse-hour` and `fuse-day`: the spend fuse tripped

Every public route answers `429` before any code runs ([ADR-0017](adr/0017-spend-fuse.md)). Pages show a rate-limit message, and senders retry later.

1. Dashboard → **Table**: when write units rose, and whether they have stopped.
2. The fourth query above, on the capture log group: which bins were written.
3. When the writes have stopped, [reset the fuse](#resetting-the-fuse).

## Resetting the fuse

A redeploy restores the throttles from Terraform.

1. **Wait until the flood has stopped** (write units back near zero on the dashboard).
2. **Check both fuse alarms:**

   ```sh
   aws cloudwatch describe-alarms --alarm-names hookbox-prod-fuse-hour hookbox-prod-fuse-day --query 'MetricAlarms[].[AlarmName,StateValue]' --output table
   ```

3. **Wait until `fuse-hour` is `OK`.** It sums the last hour, so this takes up to an hour after the flood.
4. **Redeploy:** `gh workflow run main.yml` (or Actions → `main` → **Run workflow**). The plan shows the throttles changing back, nothing destroyed; then both smoke tests run.

**If `fuse-day` is still `ALARM`:** it sums the last 24 hours, so it can stay in `ALARM` for up to a day. An alarm acts only when its state changes, so until it returns to `OK` by itself, a new flood can trip the fuse through `fuse-hour` only. That's enough protection (about $1 an hour). **Don't force it to `OK`** with `set-alarm-state`: CloudWatch re-evaluates it within a minute, and while the 24-hour total is still above the threshold it returns to `ALARM`, which trips the fuse again and undoes the reset.

## Rolling back

Rollback means reverting the commit that caused the problem ([ADR-0012](adr/0012-ci-cd-github-actions-oidc.md)). `main` accepts changes only through pull requests ([ADR-0023](adr/0023-public-repository.md)):

```sh
git switch main
git pull
git switch -c fix/revert-<what>
git revert <commit>
git push -u origin fix/revert-<what>
gh pr create --fill
```

Merging it redeploys dev, then prod, after the usual checks.

## Common failures

To take Hookbox down for good, see [decommissioning](decommissioning.md).

### A deploy stopped: "The plan would destroy resources"

The destroy guard ([ADR-0022](adr/0022-deploys-stop-on-destroy.md)). The run's summary lists what would be destroyed or replaced.

- **Not intended:** fix the change through a pull request.
- **Intended** (for example, a resource removed on purpose): apply that environment by hand after reading the plan, then rerun the workflow. For prod this is the one sanctioned manual apply:

  ```sh
  terraform -chdir=infra/envs/prod plan -out=prod.tfplan
  terraform -chdir=infra/envs/prod apply prod.tfplan
  rm infra/envs/prod/prod.tfplan
  ```

### A deploy failed with `AccessDenied`

The deploy role lacks a permission, usually for a new AWS service or IAM action. The error names it. Add it to `infra/bootstrap/ci.tf` ([ADR-0021](adr/0021-ci-role-permissions.md)), apply bootstrap by hand, then rerun the workflow.

### CI: "Not authorized to perform sts:AssumeRoleWithWebIdentity"

AWS refused GitHub's token: the role's trust policy doesn't match the token's subject. Compare `github_subject_prefix` in `infra/bootstrap/terraform.tfvars` with `gh api repos/<owner>/<name>/actions/oidc/customization/sub --jq .sub_claim_prefix`, and check the job doesn't use a GitHub `environment:`, which changes the subject.

### A smoke test failed

The step it stopped at, and the API's error, are in the job log. A failure in dev stops the run before prod. Run it by hand to reproduce:

```sh
scripts/smoke-test.sh "$(terraform -chdir=infra/envs/dev output -raw api_url)" "$(terraform -chdir=infra/envs/dev output -raw site_url)"
```

### A plan fails only on Dependabot's pull requests

Dependabot's pull requests see only Dependabot secrets: set `ALERT_EMAIL` there too (`gh secret set ALERT_EMAIL --app dependabot`).

### Alarm emails don't arrive

The email subscription must be confirmed once per environment:

```sh
aws sns list-subscriptions --query "Subscriptions[?contains(TopicArn, 'hookbox-prod-alarms')].[Protocol,SubscriptionArn]" --output table
```

`PendingConfirmation` means the confirmation email (subject "AWS Notification - Subscription Confirmation") wasn't clicked. Check spam. If it has expired, recreate the subscription so AWS sends a new one: `terraform -chdir=infra/envs/<env> apply -replace=module.hookbox.aws_sns_topic_subscription.alarms_email` (for prod, through a reviewed plan as above).
