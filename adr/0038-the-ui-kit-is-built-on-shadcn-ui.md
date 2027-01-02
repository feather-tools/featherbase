# ADR 0038: The UI kit's insides are built on shadcn/ui; the kit stays the one thing apps use

**Status:** Accepted (owner, 1-Jan-2027: the decision to rebuild on shadcn/ui; he delegated the design below to the builder, who recorded it in #1991) · **Date:** 2027-01-01 · **Issue:** [#1991](https://github.com/feather-tools/featherbase/issues/1991)

> **02-Jan-2027 (#2034).** The look kit is removed: a prototype is now a page in a real local Featherbase, made of the
> kit's own parts. Decision 3 named the look kit among what keeps the kit's colour names, and a consequence said its
> mockups keep working. Both now name the page look (`packages/ui-kit/page-look`), the plain classes a runtime page is
> drawn with, which is the part of the look kit that is still loaded.

## Context and Problem Statement

`@featherbase/ui-kit` had no component library under it. Every window, menu and picker was made by hand, in the kit and again in the Admin, and the behaviour was where the faults were: no window held the keyboard, menus disagreed about their keys. The look was not the problem: colours, sizes, tables and record links are consistent and guarded. Agents write shadcn/ui well and forget a home-made kit.

## Decision

1. **The kit's insides are shadcn/ui, in its Base UI style.** Only the official packages: `@base-ui/react`, and shadcn's `cn` for joining classes. `packages/ui-kit/components.json` is set up so `shadcn add <part>` puts a file in the right place.
2. **The package, its public names and the look stay.** An app's page gets the kit from the platform at run time ([ADR 0037](0037-apps-are-trusted-and-not-walls.md) §4), so a component's source is never copied into an app. shadcn's files live in `packages/ui-kit/src/ui/`, are restyled to the kit's tokens as they arrive, and are not exported. No Base UI type appears in a public prop, because an app in another repository typechecks against the kit's types alone.
3. **One palette.** shadcn's colour names are pointers to the kit's own (`src/shadcn.css`); they hold no value. shadcn's `dark:` follows `data-theme`. The kit's own parts, apps and the page look (a runtime page's classes) keep the kit's names.
4. **`cn` knows the kit's own sizes** (`text-control`, `rounded-card`, and so on). Untaught, it takes `text-control` for a colour and drops it.
5. **A window is drawn where it stands and lifted into the browser's top layer**, not moved to the end of `<body>`. So it keeps the platform's styles inside a shadow root, is over pinned headings and an app's frames whatever their z-index, and stays inside the View as write part that opened it.
6. **What shadcn lacks is assembled on top, in the kit**: record links, pickers, lists, forms from metadata.

## Considered Options

- **Keep the home-made controls and fix each.** Rejected: the same faults in a dozen places, and each fix is ours to keep right.
- **Hand the kit out as a shadcn registry of source files.** Rejected: every app would freeze its own copy, and a fix would need a release of each.
- **shadcn's Radix style.** Rejected: Base UI has been shadcn's default since July 2026 and draws inside a shadow root.
- **Windows at the end of `<body>`, as shadcn ships them.** Rejected: see 5.

## Consequences

- Good: a window, and later a menu and a picker, is written once and behaves the same everywhere.
- Good: runtime pages drawn with the page look's classes keep working, since no colour name changes.
- Bad: the JavaScript an app's page loads grows, and keeps growing as kinds of control arrive. The first window added about 131 KB minified (37 KB gzipped) to the run-time modules. About half of that is `cn`: taught the kit's sizes through `cn/config` it is about 72 KB, against 27 KB untaught. Another window is nearly free, but each new kind is not: measured in the review of #1991, the total is about 206 KB with a popover added and about 299 KB with a menu and a select too.
- Bad: an app's page loads this twice, once in the Admin's build that draws the bar and once in the run-time modules, as it already did the kit itself.
- To do: `cn` can be made smaller. Its `cn build` works out the merge tables when the kit is built, as a Vite plugin, so the page carries less than the 72 KB. It has to be set up in every build that compiles the kit (the Admin, the run-time modules, the tests, an app's own tests), so it is a piece of work, not a line.
- Bad: a shadcn file is restyled as it arrives, so taking an upstream update of one is a merge by hand.
- Known gap: two copies of the kit on one page, each with a modal open ([Base UI #6211](https://github.com/mui/base-ui/issues/6211)).
