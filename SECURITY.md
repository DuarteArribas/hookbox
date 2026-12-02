# Security policy

## Supported versions

Only the latest release receives security fixes.

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Reporting a vulnerability

**Please don't open a public issue.** Report it privately through GitHub instead: the repository's **Security** tab → **Report a vulnerability** ([direct link](https://github.com/DuarteArribas/hookbox/security/advisories/new)). Only the maintainer sees it.

Please include:

- what an attacker could do, and what they'd need first;
- the steps to reproduce it;
- the affected part: capture, the page API, live updates, the site, the infrastructure, or CI.

Reports are handled on a best-effort basis. You'll get an answer once the report has been read, and credit in the fix's release notes if you'd like it.

## Testing against the live service

Please test against your own deployment rather than the public one. The live service is protected by rate limits and a spend fuse that shuts every public route when usage spikes ([ADR-0017](docs/adr/0017-spend-fuse.md)), so volume testing takes it offline for everyone. Never send real secrets to a capture URL.

## What's in place

The threat model ([docs/05-threat-model.md](docs/05-threat-model.md)) lists the threats considered and how each is handled. The main decisions are in the ADRs, notably [ADR-0009](docs/adr/0009-view-token-storage.md) (view tokens), [ADR-0020](docs/adr/0020-site-deploy-and-csp.md) (Content-Security-Policy), [ADR-0021](docs/adr/0021-ci-role-permissions.md) (CI roles) and [ADR-0023](docs/adr/0023-public-repository.md) (the public repository).
