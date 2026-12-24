# ADR 0035: The platform ships no app

**Status:** Accepted (owner, 24-Dec-2026) · **Date:** 2026-12-24 · **Supersedes in part:** [ADR 0014](0014-one-repo-for-platform-and-apps.md) (§1's `example-apps/`, "apps shipped with the platform") and [ADR 0029](0029-apps-depend-on-named-packages-packed-at-a-commit.md) (the `tickets` package in its table) · **Issue:** [#1803](https://github.com/feather-tools/featherbase/issues/1803)

## Context and Problem Statement

ADR 0014 kept two apps in this repository as apps shipped with the platform: Tasker and Tickets.
Tasker went first (#1600). Tickets was then built further in a client's own repository, where it is
used, while the copy here stayed. Every fix had to be made twice and the copy here was already behind.
The owner, 24-Dec-2026: "The platform tickets app has to go".

About fifty of the platform's test files installed that copy. Some of what the platform promises every
app, such as mail that leaves only after the action has committed, was tested nowhere else.

## Decision

**This repository ships no app.** `example-apps/tickets` is removed, and `tickets.tgz` is no longer
packed for other repositories. The platform's own image holds no app; a site's image holds the apps
its site file names.

**The platform's tests install made-up apps from `test-apps/`.** Where a test needs a whole app, with a
page, private rows, actions and mail, it uses **Repairs** (`test-apps/repairs`). It is small on purpose:
it grows only when a promise of the platform needs it, never to be useful to someone. It is not offered
on the Apps page.

**`platform:<path>` stays in site files.** The made-up site `made_up_client/repairs-only` uses it, and
it is how a site would name an app the platform ships again. The tools still know an `example-apps`
folder for the same reason; nothing is in it.

## Considered Options

- **Keep Tickets here and bring the client's version back into it.** One copy again, but the platform
  repository would hold an app built to one client's needs, and that client would wait for a platform
  release to change it.
- **Point the platform's tests at the client's Tickets.** The platform's tests would then depend on a
  repository this one must not need, and would break when the client changes its app.
- **Many tiny apps, one for each test.** Several already exist and stay. The tests here need the same
  handful of things together, which would mean writing most of Repairs several times.

## Consequences

- A client that names `platform:example-apps/tickets` keeps it through its pinned platform version.
  Before it raises that version it must name its own Tickets, or none, and import nothing from
  `tickets.tgz`.
- An instance built from this repository without naming a site carried Tickets in its image. Its next
  build does not. Rows are kept, but an installed Tickets does not run there until its code is supplied
  from somewhere else.
- The platform still raises tickets in an installed app named `tickets` in four places: accounts nobody
  is linked to, master data differences, a comment turned into a ticket, and removing an app. This
  decision leaves them as they are. Their tests use a stand-in, `test-apps/fixtures/tickets-stand-in`.
