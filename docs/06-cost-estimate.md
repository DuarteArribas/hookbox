# 06: Cost estimate

> **Phase:** 5, Security and risk · **Status:** Approved (2026-11-18), revised during Phase 7 (CloudFront, alarms, dashboards) and Phase 12 (measured cost) · **Last updated:** 2026-12-02
> Builds on the [capacity estimate](02-requirements.md#capacity-estimate-back-of-the-envelope), the [limits](02-requirements.md#limits) and the [key design](04-detailed-design.md#key-design). Recompute when a price, a limit or the key design changes.

## Conventions

- Prices are for **us-east-1** ([ADR-0010](adr/0010-region-us-east-1.md)), checked on 2026-11-18. Each is labelled:
  - `verified`: read on an AWS page, linked.
  - `example`: taken from a worked example on an AWS pricing page, because the rate table didn't load.
  - `unverified`: not yet checked, so don't rely on it.
- Figures are rounded. They are for decisions, not invoices.

## Prices used

| Service | Item | Price | Source |
| --- | --- | --- | --- |
| API Gateway HTTP API | Requests, metered per 512 KB | $1.00 per million | `example` ([pricing](https://aws.amazon.com/api-gateway/pricing/)) |
| API Gateway | Requests refused by API Gateway's own throttling | Not charged | `verified` ([docs](https://docs.aws.amazon.com/apigateway/latest/developerguide/api-gateway-pricing.html)) |
| API Gateway WebSocket | Messages, metered per 32 KB | $1.00 per million | `example` ([pricing](https://aws.amazon.com/api-gateway/pricing/)) |
| API Gateway WebSocket | Connection-minutes | $0.25 per million | `example` ([pricing](https://aws.amazon.com/api-gateway/pricing/)) |
| Lambda | Requests | $0.20 per million | `verified` ([pricing](https://aws.amazon.com/lambda/pricing/)) |
| Lambda | Compute, Arm | $0.0000133334 per GB-second | `example` ([pricing](https://aws.amazon.com/lambda/pricing/)) |
| Lambda | Free every month | 1 million requests, 400,000 GB-seconds | `verified` ([pricing](https://aws.amazon.com/lambda/pricing/)) |
| DynamoDB on-demand | Writes: 1 write unit per KB, twice that in a transaction | $0.625 per million write units | `example` ([pricing](https://aws.amazon.com/dynamodb/pricing/on-demand/)) |
| DynamoDB on-demand | Strongly consistent reads: 1 read unit per 4 KB | $0.125 per million read units | `example` ([pricing](https://aws.amazon.com/dynamodb/pricing/on-demand/)) |
| DynamoDB | Storage, after the free 25 GB | $0.25 per GB-month | `example` ([pricing](https://aws.amazon.com/dynamodb/pricing/on-demand/)) |
| CloudWatch | Log ingestion, after 5 GB free per month | $0.50 per GB | `example` ([pricing](https://aws.amazon.com/cloudwatch/pricing/)) |
| CloudWatch | Alarms, after 10 free alarm metrics per account. An alarm using metric math is charged for each metric in it. Hookbox uses exactly 10: the fuse's two in each environment, and six in prod ([ADR-0024](adr/0024-lean-alarms.md)) | $0.10 per metric per month | `verified` ([pricing](https://aws.amazon.com/cloudwatch/pricing/)) |
| CloudWatch | Dashboards: 3 free per account, each with up to 50 metrics. Hookbox uses 2 (one per environment), with about 30 metrics each | Free at this size | `verified` ([pricing](https://aws.amazon.com/cloudwatch/pricing/)) |
| CloudFront | Free every month: data out to visitors, and HTTP/HTTPS requests. The site is about 80 KB per first visit with gzip (build output, M5-7), so 1 TB is over 10 million first visits | 1 TB and 10 million requests | `verified` ([pricing](https://aws.amazon.com/cloudfront/pricing/pay-as-you-go/)) |
| S3, SNS email | The site's files (under 1 MB) and their uploads; notifications | Within free allowances at this traffic | `unverified` |

## What one operation costs

### A capture

Each capture: one HTTP API request, one invocation of `capture` (Arm, 256 MB, about 0.15 s warm and 2.5 s cold, measured in M3-12), and these DynamoDB operations ([04](04-detailed-design.md#how-each-pattern-is-answered)):

| Operation | Typical (7 KB, bin not full) | Worst case (256 KB body, bin full) |
| --- | --- | --- |
| Counters: second, minute, day | 3 write units | 3 |
| Detail item (headers + body) | 8 | 257 |
| Summary item | 1 | 1 |
| Bin record update | 1 | 1 |
| Delivery index entry | 1 (GitHub, Stripe) | 1 |
| Eviction of the oldest request (summary + detail) | none | 258 |
| **Write units** | **about 14** | **about 521** |
| Reads (token pointer, bin, index, connections) | about 4 read units | about 4 |

| | Typical | Worst case |
| --- | --- | --- |
| DynamoDB | $0.0000090 | $0.000326 |
| API Gateway | $0.0000010 | $0.0000010 |
| Lambda | $0.0000005 warm, $0.0000085 cold | $0.0000009 |
| **Per capture** | **about $0.00001 warm, $0.00002 cold** | **about $0.00033** |

**What this shows:** DynamoDB writes dominate, and they grow with body size. Eviction doubles the cost of a large capture, because deleting an item costs as much as writing it. The worst case is about 30 times the typical one.

### A page call

| Call | Main cost | About |
| --- | --- | --- |
| List the bin (100 summaries, ~50 KB) | 13 read units + request + invocation | $0.000003 |
| Create a bin | Transaction of 3 small items (6 write units) + IP counter | $0.000006 |
| Delete all requests of a full bin of large bodies | 100 × 258 write units | **$0.016** |
| A connection open for a month | 43,200 connection-minutes | $0.011 |

## A normal month

Assumptions from the [capacity estimate](02-requirements.md#capacity-estimate-back-of-the-envelope): about 20 visitors a day, ~1,000 captures a day (~30,000 a month), ~7 KB each, and each visitor's page open about an hour a day.

| Item | Monthly volume | Cost |
| --- | --- | --- |
| Capture: DynamoDB | 30,000 × ~14 write units, ~4 read units | $0.28 |
| Capture: API Gateway | 30,000 requests | $0.03 |
| Pushes | ~30,000 messages | $0.03 |
| Page calls | ~10,000 | $0.02 |
| Connection-minutes | ~36,000 | $0.01 |
| Lambda | ~40,000 invocations, ~25,000 GB-seconds (most captures cold) | $0 (free allowance) |
| Storage | ~14 MB | $0 (free 25 GB) |
| Logs, alarms | ~15 MB of logs, fewer than 10 alarms | $0 (free allowances) |
| **Total** | | **about $0.40** |

This is within [NFR-11](02-requirements.md#non-functional-requirements) (≤ $1/month). The rate-limit counters are about a fifth of the capture cost, and that's the price of having them.

**On the AWS Free plan:** nothing is charged, and $0.40 a month barely touches the $100 sign-up credit. The plan still ends after six months ([AWS docs](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html)). Hookbox runs on the Free plan only, so it ends when the plan ends ([R-3](07-risk-register.md#risks)).

## Measured

Usage cost from Cost Explorer, grouped by service, with credits excluded so it shows what the usage cost, not what was billed:

| Month | Usage cost | What ran |
| --- | --- | --- |
| November 2026 | **$0.01** (`measured`) | The whole build: dev from milestone M2, every deploy and test, the spend fuse's test trips, the freshness measurements, and prod from 30 November |
| December 2026, to the 2nd | **$0.00** (`measured`) | Dev and prod idle, plus a full teardown and rebuild of dev |

Every service rounds to $0.00 on its own. Some services Hookbox doesn't use (for example Secrets Manager and Glue) also appear at $0.00, most likely from console activity in the account. The estimate of about $0 a month holds.

## Worst cases

What an attacker can make Hookbox spend, at each limit, if nothing else stops them:

| Attack | Bounded by | Per hour | Per month, if held |
| --- | --- | --- | --- |
| Large captures at the global ceiling (10/s) | Global capture ceiling | **$12** | $8,600 |
| Listing at the read throttle (5/s) | Page API throttle | $0.05 | $39 |
| Creating bins at the creation throttle (1/s) | Page API throttle | $0.02 | $16 |
| Holding connections open | Ticket throttle: at most ~3,600 open at once | $0.05 | $39 |
| Refused requests (`429` from API Gateway) | Not charged | $0 | $0 |

Only captures are expensive, which is why the spend fuse exists ([ADR-0017](adr/0017-spend-fuse.md)).

## Guardrails

Three layers, each catching what the one before lets through ([ADR-0017](adr/0017-spend-fuse.md)):

| Layer | Watches | Trips at | Catches | Damage before it acts |
| --- | --- | --- | --- | --- |
| Fuse alarm, last hour | Table write units | ~1.6 million (~$1) | Fast attacks, such as large captures at the ceiling (~$12 an hour) | About $1–2 |
| Fuse alarm, last 24 hours | Table write units | ~3.2 million (~$2) | Slow attacks under $1 an hour | About $2 |
| Billing alert ([NFR-11](02-requirements.md#non-functional-requirements)), the budget in [aws-account.md](aws-account.md#budget) | The month's forecast and actual cost, before credits | Over $1 | Very slow attacks under $2 a day, and page or connection abuse | A few dollars, then a person acts |

- Both fuse alarms are evaluated every minute over a sliding window ([AWS docs](https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation.html)), so they trip as soon as the window's total passes the threshold.
- **Honest traffic** uses about 14,000 write units a day, about 0.4% of the 24-hour threshold. An honest bin that fills its daily cap with maximum-size bodies would use about 520,000, still under both.
- Each alarm watches one metric. Together with the monitoring alarms ([ADR-0013](adr/0013-observability-cloudwatch.md)), they are expected to stay within the 10 free alarm metrics.
