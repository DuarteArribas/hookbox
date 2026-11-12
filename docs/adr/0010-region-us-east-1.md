# ADR-0010: Deploy to us-east-1

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Most of Hookbox's AWS resources (API Gateway, Lambda, DynamoDB) live in one region. The page itself is served worldwide through CloudFront ([ADR-0003](0003-frontend-react-spa.md)), so the region mainly affects API, push and capture traffic.

## Decision drivers

- **D4:** running cost close to zero.
- Latency of captures (senders) and API calls (the page).
- All chosen services must be available in the region.
- Data residency of captured content.

## Options considered

1. **us-east-1** (N. Virginia).
2. **eu-west-1** (Ireland).
3. Another region close to a specific user base.

## Decision

**Option 1, us-east-1.**

- Usually the lowest prices.
- Close to many common webhook senders.
- Hosts AWS features that are only available there, such as billing metrics used for cost alarms.
- Every service Hookbox uses is available.

## Consequences

- **Good:** lowest cost, and billing alarms live in the same region.
- **Bad:** users in Europe add a transatlantic round trip to each API call. Captures are measured on the server ([NFR-1](../02-requirements.md#non-functional-requirements)) and aren't affected.
- **Bad:** captured data is stored in the United States, which may matter for data-protection questions if Hookbox ever handles sensitive personal data.
- **Bad:** us-east-1 is the largest region and has had some of AWS's largest outages. The availability target ([NFR-4](../02-requirements.md#non-functional-requirements)) tolerates this.
- **Neutral:** the region is a single Terraform variable. Moving means redeploying and losing temporary data.

## Reversal trigger

If most users turn out to be far from the US, or a data-residency requirement appears: move to a region closer to them.
