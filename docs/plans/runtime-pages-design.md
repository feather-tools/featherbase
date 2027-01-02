# Runtime pages: the design

**Status:** Accepted (owner, 23-Dec-2026) · **Issue:** [#1410](https://github.com/feather-tools/featherbase/issues/1410) · **Decision:** [ADR 0032](../../adr/0032-a-runtime-page-is-one-html-file.md) · **What it promises:** `openspec/specs/runtime-pages/spec.md`

## The problem

A new screen is drawn as an HTML prototype, rebuilt in React, merged and deployed before anyone can use it.
Each round takes long, and the rebuilt screen loses what was agreed in the prototype. The aim is the pace of a
Claude artifact: say it, see it, play with it, change it, with real data.

## The idea

**A page is one HTML file saved in Featherbase.** It opens at its address the moment it is saved. There is no
build, merge or deploy between a change and the screen, and a window that has the page open shows the change by itself.

You start from the platform's own screen and go only as far as you need:

| Step | You write | You get |
|---|---|---|
| 0. As it is | `<fb-list table="Task"></fb-list>` | The platform's list: search, filters, saving, links, permissions |
| 1. Minus | `without="bulk, views, quick-filter"` | The same list with those pieces gone |
| 2. Plus | `<fb-action label="Mark Done" set="status = Done">` inside it | Your own button on each row; `<fb-column>` adds a column the page works out |
| 3. Your own | Any HTML, CSS and script | A board, a calendar, one large number. It still saves and runs actions through `fb` |

One page may mix all four. A board can open the platform's form; a list can sit beside a figure the page works out.

`<fb-form>` is the platform's form with the same minus and plus. `<fb-record>` is a link to a record.
A `<button data-header>` is drawn by Featherbase in the page's header.

## React stays, inside

The list and the form a tag places are the same React components the Admin and every app use. Nothing is
rewritten, and a fix to the list reaches every page. Only the page around them is HTML, because HTML needs no build,
an agent writes it well, and it is drawn in Featherbase's look: pages load the page look's classes
(`packages/ui-kit/page-look`).

## Pages are trusted

Pages are written by the people who build for a client and, later, by people at the client. They are trusted as
apps are (ADR 0037), so there is no sandbox. A page runs as the person looking, with their sign-in; it may call any address of the
server and load a library.

- **The server decides what the person may read and change**, as for every other screen. A page adds no right.
- **The frame is not a wall.** A page is drawn in an ordinary frame so its styles stay off the shell and every edit
  starts in a clean document.
- **The price:** a page's script acts as whoever opens it, an administrator included. Writing pages is therefore a
  developer's right. That is System Manager, for now (owner, 23-Dec-2026). Decide again before people at a client write pages.

## What keeps pages looking right and working

1. **One look.** Pages have Featherbase's tokens, font and `fb-` classes. The guide says to write CSS for layout only.
2. **A good page to copy.** The guide an agent reads (`page_guide`) holds a whole working page, which a test saves.
3. **Ready-made hard parts.** Lists, forms, pickers and saving are the platform's, not rewritten on each page.
4. **Tags are checked on save.** A Table, column or setting that is not there is refused with its line, every mistake
   at once. A page's own script is not checked.
5. **What fails is reported back.** The first error a builder sees on a page is kept on it, and the agent reads it.
6. **Draft and published.** A change is a draft beside the live page. Everyone else sees it after Publish.

Rules that must always hold, or that change several rows together, belong in an app's action on the server. A page calls it: `fb.run('tickets/close', …)`.

## Not in this slice

- **An agent seeing the page.** It should look at a screenshot before it shows a person. Next step, and the largest
  gain left for design.
- **History.** Going back to an earlier version of a page.
- **Moving a page** from one site to another, or into an app's folder in Git.
- **Taking pieces off the platform's own Table screens.** Minus and plus work on a page, not yet on the Admin's list of a Table.
- **A dialog of a page's own dims only the page**, not the sidebar, since it is drawn in a frame.

## What it replaces

The first slice (#1411) stored a page as JSON made of ten parts. Each new need was a new part to build, test and
deploy, which is the wait this work exists to remove. Its Page Table, addresses, drafts, home page cards and agent tools are kept.
