# ADR-0003: React single-page app, hosted on S3 and CloudFront

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

The inbox must update live without reloading (FR-9) and has a lot of client-side state: unread markers, sorting, filters, badges and rows arriving over a push connection. [ADR-0002](0002-serverless-architecture.md) rules out an always-on server, so the frontend must work as static files plus a JSON API.

## Decision drivers

- **D1:** push within 1 s, which needs JavaScript in the browser holding a WebSocket.
- **D4:** running cost about $0/month.
- Maintainability of a UI with rich live state.

## Options considered

1. **Server-side rendering** (Flask templates on Lambda): every page view runs code, with cold starts on page loads. JavaScript is still needed for the live parts.
2. **Single-page app, plain JavaScript:** no build step, no dependencies, but live UI state becomes hard to keep organised.
3. **Single-page app with a framework:** React, Vue, Svelte or Angular.
4. **Next.js** (a React meta-framework): its main features (server-side rendering, server routes) need a running server.

## Decision

**Option 3, with React, TypeScript and Vite.**

- **React:** the most widely used UI framework, with the largest ecosystem.
- **TypeScript:** type checking at build time catches mismatches with the API, such as a missing field, before they reach the browser.
- **Vite:** the dev server and build tool. It produces the static files.

**Hosting:** the built files are stored in a **private S3 bucket** and served through **CloudFront**. Origin Access Control (OAC) lets only CloudFront read the bucket. CloudFront provides HTTPS and caching.

## Consequences

- **Good:** no server for the frontend. Near-zero hosting cost. HTTPS and caching are included.
- **Bad:** a JavaScript build toolchain (Node.js, npm dependencies) to maintain alongside the Python backend.
- **Bad:** the first page load downloads the whole app before anything renders. Acceptable for a tool that users keep open.

## Reversal trigger

If the UI stays small enough that a framework is clearly overkill, or if search-engine indexing of pages becomes a requirement (which favours server-side rendering).
