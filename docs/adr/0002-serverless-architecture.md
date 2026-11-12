# ADR-0002: Serverless architecture on AWS

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Hookbox needs compute for three jobs: capturing webhooks, serving a JSON API to the single-page app, and pushing new requests to open pages. Traffic is low and bursty: about 1,000 captures a day, with long idle periods ([capacity estimate](../02-requirements.md#capacity-estimate-back-of-the-envelope)). The running cost must stay close to $0/month, and the whole system must be recreatable from Terraform.

## Decision drivers

- **D4:** running cost about $0/month (NFR-11).
- **D3:** capture p95 under 300 ms (NFR-1).
- **D1:** push within 1 s (NFR-2).
- **D5:** a global ceiling on capture traffic (NFR-10).
- Low operational burden ([vision: operable](../01-vision.md#engineering-goals)) and full recreation from code (NFR-13).

## Options considered

1. **All serverless:** AWS Lambda for all code, API Gateway for HTTP and WebSocket traffic, static files on S3 + CloudFront, managed databases.
2. **One always-on VM** (EC2) running the whole system with Docker Compose: web/API server, database, cache and a push server.
3. **Mixed:** Lambda for capture, a VM for the website, API and push connections.
4. **Containers on Fargate:** the same services as option 2, run as managed containers.

## Decision

**Option 1, all serverless.**

- **Cost (D4):** serverless is billed per use, so an idle system costs nothing. The estimated running cost at our load is about $0.30/month. A VM or a container is billed per hour even when idle, which adds roughly $7–12/month for the smallest options, for a system that is idle most of the time.
- **Push (D1):** API Gateway's WebSocket API holds the browser connections, so no always-on process of ours is needed.
- **Ceiling (D5):** API Gateway has built-in throttling.
- **Operations:** there are no servers to patch, restart or back up by hand.

Option 2 has real strengths: every component runs locally exactly as in production, there are no cold starts, and there's no vendor lock-in. It loses on cost and operational burden. Option 3 pays for a VM *and* adds a second operating model. Option 4 has the always-on cost of option 2 with more moving parts.

## Consequences

- **Good:** near-zero cost when idle. Scales automatically. Nothing long-running to maintain.
- **Bad: cold starts.** After an idle period, the first request to a function waits while AWS starts an execution environment. Each environment handles one request at a time, so a burst after a quiet period causes several cold starts. This directly threatens NFR-1. **Mitigation:** keep the capture function small, with minimal dependencies, and measure its p95 early.
- **Bad: vendor lock-in.** Lambda, API Gateway and DynamoDB APIs are AWS-specific. Accepted: moving away would mean rewriting the infrastructure layer.
- **Bad: harder local development.** Production can't be run locally as a whole. Tests use AWS service fakes (for example `moto`).

## Reversal trigger

If the measured capture p95 stays well above 300 ms because of cold starts, after keeping the function minimal, revisit this decision. The options then: paid always-warm capacity for the capture function, relaxing NFR-1, or running capture in a container.
