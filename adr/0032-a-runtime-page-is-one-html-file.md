# ADR 0032: A runtime page is one HTML file, trusted, with the platform's screens as tags

**Status:** Accepted (owner, 23-Dec-2026) · **Date:** 2026-12-23 · **Issue:** [#1410](https://github.com/feather-tools/featherbase/issues/1410)

## Context and Problem Statement

A custom screen has to go through a build, a merge and a deploy before anyone can try it. The first attempt to
remove that wait stored a page as JSON naming parts from a catalog. That kept pages safe and checked, but each need
the catalog lacked was new platform code, with the same wait.

The owner asked (23-Dec-2026) to drop the JSON, accepted looser checking, and described customising as taking the
platform's screen, taking things off it, adding a few things, and beyond that a fully custom page that can still call
actions. The owner also ruled out a sandbox: pages are written by trusted people, and exist to iterate fast.

## Decision

1. **A page is one HTML file**, kept in the `Page` Table: `html` is what everyone sees, `draft_html` what is being
   worked on. Saving it is all it takes to change the screen.
2. **The platform's own screens are tags**: `<fb-list>`, `<fb-form>`, `<fb-record>`. They draw the shared React
   components of `@featherbase/ui-kit`. A setting takes named pieces off (`without`); `<fb-action>` and `<fb-column>` add to them.
   Everything else is ordinary HTML, CSS and script, with `fb` as a short way to read, save, run actions and open records.
3. **A page is trusted**, as a package is (ADR 0030). It runs as the person looking, with their sign-in, and may call
   anything on the server. The server's permissions are the only guard. It is drawn in a frame of the same origin, for clean styles and a
   fresh document on each edit, not as a wall.
4. **Tags are checked when a page is saved**; its script is not.

## Considered Options

- **JSON of parts from a catalog.** Dropped: the catalog is the bottleneck.
- **One React component per page, compiled in the browser.** It needs a compiler in the page or on the server, and
  the prototype still has to be rewritten. Tags give the same components with neither.
- **HTML in a sandbox, with a bridge that allows each call.** Built and removed the same day. It protects against
  authors nobody trusts, which is not the case here, and costs every page a declaration of what it uses, outside
  libraries and direct calls.
- **HTML drawn straight into the shell's document.** A page's styles would reach the sidebar, and what an old
  version of its script left running would stay after an edit.

## Consequences

- A page works seconds after it is described, and the prototype agreed with users can be the page.
- A page's script acts as whoever opens it, an administrator included. Writing pages is a developer's right: System
  Manager today. Widening it, for people at a client, is a decision of its own.
- The tags and `fb` become an interface that saved pages depend on. Changing one means changing the pages that use it.
- A mistake in a page's script is found when it runs, not when it is saved. The first one a builder meets is kept on
  the page for the agent that wrote it.
