# ADR-0001: Record architecture decisions

- **Status:** Accepted
- **Date:** 2026-11-12

## Context

Hookbox will make several significant design choices (compute model, database, push mechanism…). Without a record, the reasons behind them get lost, and later changes are made without knowing which trade-offs they undo.

## Decision drivers

- Decisions must stay understandable to future contributors.
- The vision lists "documented decisions" as an engineering goal ([01-vision.md](../01-vision.md#engineering-goals)).

## Options considered

1. **No formal record:** reasons live in commit messages and memory.
2. **One growing design document:** easy to write, but old reasoning gets overwritten.
3. **Architecture Decision Records (ADRs):** one short file per decision, in a lightweight MADR-style format.

## Decision

Option 3. Each significant decision gets an ADR in `docs/adr/`, numbered in order and based on [template.md](template.md).

- An accepted ADR is **never edited**. A changed decision gets a new ADR that supersedes the old one, and the old one's status is updated to point to it.
- [03-architecture.md](../03-architecture.md#decisions) lists every ADR.

## Consequences

- **Good:** the history of *why* is preserved, including the options we rejected.
- **Bad:** a small writing cost per decision.

## Reversal trigger

If ADRs stop being read or kept up to date, we replace them with something lighter.
