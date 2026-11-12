# ADR-0009: Keep the view token in localStorage and send it in a header

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

A guest's browser holds the bin's view token ([FR-1](../02-requirements.md#guest-bin--v01)) and must present it on every API call and when requesting push tickets ([ADR-0006](0006-push-websocket-tickets.md)). The token must survive page refreshes ([FR-2](../02-requirements.md#guest-bin--v01)).

The page is served from the CloudFront address ([ADR-0003](0003-frontend-react-spa.md)), and the API from API Gateway's own address. Browsers treat these as different sites. Cookies set for one site aren't reliably sent along with requests to another (third-party cookies are increasingly blocked).

Hookbox displays content written by anyone who knows a capture URL, so a rendering mistake could run an attacker's script on the page (stored XSS).

## Decision drivers

- **D7:** nobody can see another person's bins or requests.
- Simplicity: no extra routing layer.
- The token must persist across refreshes in the same browser.

## Options considered

1. **localStorage + `Authorization` header:** the page reads the token and sends it in a header. The API allows the page's origin through CORS.
2. **`HttpOnly` cookie, with the API served through the same CloudFront distribution** (`/api/*`), so page and API share one site. Scripts can't read the token. Requires CSRF protection (`SameSite` cookies) and extra routing.
3. **`sessionStorage`:** cleared when the tab closes, which breaks FR-2.

## Decision

**Option 1.**

- The view token is kept in `localStorage` and sent in the `Authorization` header.
- The API allows only the page's own origin (CORS).
- **XSS is prevented at the source** ([NFR-17](../02-requirements.md#non-functional-requirements)): captured content is always rendered as text, never as HTML, and the page sends a strict Content-Security-Policy that allows only our own scripts.

Option 2 keeps the token away from scripts, but an XSS bug would still let an attacker's script read the page's data directly. Preventing XSS is required either way, and option 1 needs no extra routing.

## Consequences

- **Good:** simple, and it works with the page and the API on different addresses.
- **Good:** no cookies, so no CSRF to defend against.
- **Bad:** if an XSS bug slipped through, a script could read the token. The exposure is limited to the guest bins that browser holds.
- **Bad:** content rendering must be reviewed carefully. Bodies must never be inserted as HTML.

## Reversal trigger

If Hookbox gets a custom domain (page and API on the same site), or if account sessions (v0.2) need stronger protection: move tokens to `HttpOnly`, `Secure`, `SameSite` cookies.
