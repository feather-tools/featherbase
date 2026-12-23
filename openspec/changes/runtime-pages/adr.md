# ADR Review Manifest

- Status: completed
- Review date: 2026-12-23

## Review Summary

One durable decision is new: what a runtime page is made of and how far it is trusted. It is recorded as ADR 0032 with the status Proposed, for the owner to accept.

## In-Force ADRs Reviewed

- ADR 0006 (React, Hono, Postgres): honoured. The tags draw the kit's React components.
- ADR 0015 (ADRs are never edited): honoured. The draft ADR of the JSON slice was never merged, so nothing is superseded.
- ADR 0021 (agents reach Featherbase through the HTTP API over MCP): honoured. Each tool makes inner requests with the person's own token.
- ADR 0030 (packages are trusted; modules served at run time): followed. A page is trusted the same way and loads the same modules.
- ADR 0031 (one file per site): not touched.

## New Durable ADRs Created

- `adr/0032-a-runtime-page-is-one-html-file.md` (Proposed).

## Superseded ADRs

- None.
