# ADR 0032: No page is saved on a site at run time; a screen is code in an app

**Status:** Accepted (owner, 02-Jan-2027) · **Date:** 2026-12-23 · **Changed:** 02-Jan-2027 (#2041) · **Issue:** [#1410](https://github.com/feather-tools/featherbase/issues/1410), [#2041](https://github.com/feather-tools/featherbase/issues/2041)

> **02-Jan-2027 change (#2041).** This ADR said the opposite: a page was one HTML file, saved on a site at run time
> through agent tools, with the platform's list and form placed in it as tags. The owner, 02-Jan-2027: "Let's remove
> this whole concept of runtime pages." There is one way to make a screen. Runtime pages stood in for prototypes while
> prototyping was slow; a prototype is now a live page in a real local Featherbase (`pnpm prototype`, #2034). The React
> form of the same idea, the draft PR #1758, is closed too.

## Context and Problem Statement

A custom screen has to go through a build, a merge and a deploy before people on a site can use it. Should a person, or
their agent, be able to save a screen straight onto a site instead?

## Decision

1. **A screen is code in an app**, made of the parts in `@featherbase/ui-kit`. Nothing on a site stores a page's HTML,
   script or parts to be drawn later.
2. **A screen is tried out with `pnpm prototype`**, where it is made of the same parts, so what people agree to is what
   gets built.

Home Pages, Dashboards and Datasets are not affected: each is rows of a Table that the platform's own screens draw.

## Considered Options

- **One HTML file per page, with the platform's screens as tags** (this ADR, 23-Dec-2026 to 02-Jan-2027). Dropped: a
  second way to make every screen, with its own tags, its own look and its own frame to keep in step with the kit. It
  was never finished, and one page was saved on a live site in that time, which is now in an app.
- **JSON of parts from a catalog.** Dropped: each need the catalog lacked was new platform code, with the same wait.
- **One React component per page, compiled at run time.** Dropped with the HTML form, for the same reason.

## Consequences

- One set of parts to learn and to fix, and a screen's history, review and tests are where the rest of the app's are.
- A new screen reaches a site only with a deploy.
- The `Page` Table and what it held are dropped from every site by a migration.
