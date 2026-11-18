# ADR-0017: A spend fuse that shuts the public routes

- **Status:** Accepted
- **Date:** 2026-11-18
- **Amends:** [ADR-0014](0014-lambda-function-per-job.md) (adds a fourth function)

## Context

Every Hookbox route is public and billed per use. API Gateway throttling ([ADR-0008](0008-rate-limiting.md)) and the per-bin and per-IP counters limit **how fast** requests arrive, not **how many** arrive in total:

- One capture costs about $0.00002 for a typical 7 KB request, and about $0.0003 at the maximum body size with a full bin, because DynamoDB charges per KB written and eviction deletes an equally large item ([05 threat model](../05-threat-model.md#volume-and-cost)).
- The global capture ceiling must allow one honest bin's burst ([limits](../02-requirements.md#limits)). Held for a month by an attacker, it would allow about 26 million captures: thousands of dollars at the worst case.
- On the AWS Free plan, no charges are made, but the account closes when its credits run out, so the same attack shuts down every environment.

Honest traffic costs about two cents a day ([capacity estimate](../02-requirements.md#capacity-estimate-back-of-the-envelope)). No single rate is both high enough for honest bursts and cheap if sustained.

## Decision drivers

- **NFR-11:** about $1/month, with a billing alert.
- **NFR-10:** a global ceiling protects the budget even against many bins or IPs.
- **D5:** a flood on capture must not take the rest of the system, or the account, with it.

## Options considered

1. **Rate limits only, with a lower ceiling.** Rejected: a ceiling low enough to bound a month's cost blocks honest bursts.
2. **A billing alert only.** AWS billing data arrives hours late, and the operator must act by hand, possibly overnight.
3. **A spend fuse driven by alarms:** alarms on near-real-time usage metrics automatically shut the public routes.
4. **A spend fuse that checks totals itself:** a scheduled function reads usage for the last hour, day and month and trips past any budget. It's stricter against very slow attacks, but it means code to write and test, and it pays for every metric read. Rejected: sliding-window alarms give nearly the same protection with no code.

## Decision

**Option 3, with the billing alert as a last layer.**

- **Two CloudWatch alarms** watch the table's consumed write units, which are almost all of a capture's cost ([06 cost estimate](../06-cost-estimate.md#what-one-operation-costs)):
  - one over the last hour, at about $1 of writes,
  - one over the last 24 hours, at about $2 of writes.

  CloudWatch evaluates alarms every minute over a sliding window ([AWS docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation.html)), so both trip as soon as their window's total passes the threshold. The values are the [spend fuse](../02-requirements.md#limits) in the limits table.
- **Very slow attacks** (under about $2 a day) don't trip the fuse. The monthly billing alert ([NFR-11](../02-requirements.md#non-functional-requirements)) tells the operator.
- **Page routes and connections** are not watched by the fuse. Their throttles bound them to tens of dollars a month at most ([06 worst cases](../06-cost-estimate.md#worst-cases)), and the billing alert covers them.
- When either alarm fires, a fourth function, **`fuse`**, sets the throttle of every public route to zero. Every request then gets API Gateway's own `429`, before any function runs. The operator is notified through the existing alarm topic ([ADR-0013](0013-observability-cloudwatch.md)).
- `fuse`'s role may change only the throttling settings of Hookbox's own APIs.
- **Reset:** the operator redeploys through the pipeline, which restores the throttle values from Terraform. The fuse's change is the one deliberate change made outside Terraform ([NFR-13](../02-requirements.md#non-functional-requirements)), and the next deploy undoes it.

## Consequences

- **Good:** a fast or slow capture attack costs about $1–2 before the fuse trips, whatever the attacker's scale. Slower ones reach the operator through the billing alert.
- **Good:** no code beyond `fuse` itself, and two alarms on one metric each.
- **Good:** on the Free plan, credits can't be drained in one attack.
- **Bad:** an attack becomes an outage. Hookbox stays down until the operator resets it, which costs availability ([NFR-4](../02-requirements.md#non-functional-requirements)) to protect the budget.
- **Bad:** a fourth function and its role to build, test and keep in Terraform.
- **Bad:** usage metrics only approximate the bill. The threshold must be recomputed when prices or limits change.

## Reversal trigger

- If the fuse trips on honest traffic: raise the thresholds.
- If outages caused by attacks become frequent: add a cheaper first line in front of API Gateway (for example AWS WAF rate rules), accepting its cost.
