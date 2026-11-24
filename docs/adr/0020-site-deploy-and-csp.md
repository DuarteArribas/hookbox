# ADR-0020: Site deployment and Content-Security-Policy

- **Status:** Accepted
- **Date:** 2026-11-24

## Context

[ADR-0003](0003-frontend-react-spa.md) hosts the built site in a private S3 bucket behind CloudFront. Two details remain open:

1. **How the built files reach the bucket.** The site changes far more often than the infrastructure around it.
2. **What the Content-Security-Policy allows the page to connect to** ([NFR-17](../02-requirements.md#non-functional-requirements), [TM-3](../05-threat-model.md#tokens-and-access)). The policy is a CloudFront response headers policy, attached to the distribution. The API's CORS allows the distribution's address ([ADR-0009](0009-view-token-storage.md)). If the policy also named the API's exact address, Terraform would see a dependency cycle (API → distribution → headers policy → API) and refuse to plan. Both addresses are random names that AWS assigns at creation.

## Decision drivers

- **Security:** XSS must not run or leak the view token (NFR-17, TM-3); framing must be refused (TM-7).
- **D4:** running cost about $0/month.
- One Terraform apply must be able to build a new environment from nothing (M8).
- Continuous delivery: shipping the site must not need permission to change infrastructure.

## Options considered

### Deploying the files

1. **Terraform uploads them** (one `aws_s3_object` per built file). One command does everything, and Terraform's state lists the deployed files. Every site change becomes an infrastructure apply, the site must be built before `terraform plan`, and each file's content type is set by hand.
2. **A deploy script uploads them** (`npm run build`, then `aws s3 sync`), run by hand now and by CI later.

### The CSP's `connect-src`

1. **A wildcard for API Gateway in the region:** `https://*.execute-api.us-east-1.amazonaws.com`.
2. **Two policies:** the exact API address in a `<meta>` CSP written at build time, while the header keeps what a `<meta>` tag can't carry (`frame-ancestors`).
3. **The API behind the same CloudFront distribution** (`/api/*`), so page and API share one origin: no CORS, and `connect-src 'self'`.
4. **The API address as a Terraform variable**, copied by hand from an output.

## Decision

**Deploy: option 2, a deploy script** ([scripts/deploy-site.sh](../../scripts/deploy-site.sh)).

- Hashed files under `assets/` are uploaded with `Cache-Control: public, max-age=31536000, immutable`.
- `index.html` is uploaded with `Cache-Control: no-cache`, so a deploy is visible on the next page load without a CloudFront invalidation.
- New assets are uploaded before the new `index.html`, and old assets are deleted last, so a page never points to a missing file.

**CSP: option 1, the regional wildcard.** The header policy is:

```text
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self';
connect-src https://*.execute-api.us-east-1.amazonaws.com;
base-uri 'none'; form-action 'none'; frame-ancestors 'none'
```

Why it wins:

- **Most of the protection comes from `script-src 'self'`**, which is identical in every option: injected script doesn't run at all. `connect-src` only matters once an attacker's script already runs.
- **An exact `connect-src` doesn't close the exit an attacker would use.** A running script can send the token out by navigating the page to another site, and CSP has no directive that restricts navigation.
- It keeps one policy in one place, a new environment needs a single apply, and the WebSocket API (M6) is covered by the same pattern (`wss://*.execute-api.us-east-1.amazonaws.com`) without a new cycle.

Option 3 is the cleanest design, but it reworks routing, header forwarding and caching, for a gain that is mostly about the CSP. Option 2 splits the policy between a header and the build, and the header would then have to allow every connection. Option 4 leaves a hand-copied value that can go stale, and a new environment needs two applies.

## Consequences

- **Good:** the infrastructure and the site ship independently. CI (M7) can deploy the site with permission to write to one bucket only.
- **Good:** no Terraform cycle, one CSP, one apply for a new environment.
- **Bad:** the policy allows any API Gateway API in `us-east-1`, including one an attacker controls. This is accepted, because exploiting it needs script injection, which `script-src 'self'` and text-only rendering (NFR-17) prevent.
- **Bad:** Terraform's state doesn't list the deployed files. The deploy script is one more thing to maintain.
- **Bad:** the site uses the free `*.cloudfront.net` certificate, whose TLS security policy (`TLSv1`) can't be raised without a custom domain. Current browsers negotiate TLS 1.2 or 1.3 anyway.

## Reversal trigger

If Hookbox gets a custom domain, serve the API through the same distribution (option 3), with `connect-src 'self'`, and revisit ADR-0009's cookie option at the same time. If a supported CSP directive for restricting navigation appears, revisit the case for an exact `connect-src`.
