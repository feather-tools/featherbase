# ADR 0030: Packages and modules: trusted packages, walls only where installs collide, screens from the platform at run time

**Status:** Accepted (owner, 22-Dec-2026) · **Date:** 2026-12-21 · **Supersedes in part:** [ADR 0011](0011-platform-app-instance.md) ("Trust: no sandbox now", guardrail 2, and the rejection of apps that change another app's logic), [ADR 0029](0029-apps-depend-on-named-packages-packed-at-a-commit.md) (how an app's screens get the platform's UI) · **Epic:** [#1570](https://github.com/feather-tools/featherbase/issues/1570)

## Context and Problem Statement

ADR 0011 made apps trusted: their server code runs inside the platform with full power. It also
asked that "everything an app needs is declared", so that a sandbox could one day enforce the same
list. Over two months that list grew into walls. An app may show record pages only for its own
Tables, run jobs only on its own Tables, give its own roles only, read a platform Table only through
permissions it declares, and so on. Staff are kept out of the Admin for a package's Tables. Each
wall is checked in code, so each one costs code, tests and a refusal someone has to work around.

None of these walls protects anything a person's permissions don't already protect. No sandbox is
planned, and every package is written by the maintainers or a client's developers and reviewed as
a pull request. The owner, 21-Dec-2026: "apps are not real sandboxes. Apps are more logical
constructs, more like a module. From one app, I can reach out to another app or to the featherbase,
vice versa."

Two more problems sit beside this. An app's screens bundle their own copy of the platform's UI
package (`@featherbase/shop-floor`), reached by a relative path or packed at the pinned commit
(ADR 0029), so a UI fix reaches an app only when the app is rebuilt and re-pinned. And the word
"app" now names three things: what builders make, what people switch between, and the platform's
own screens.

Three questions:
1. Which walls between packages stay?
2. Where do permissions live?
3. How does a package's screen get the platform's UI?

## Words

- **Package**: what builders make, version and install. It owns Tables, screens and logic. It
  replaces "app" and "runtime package" in code, docs and screens.
- **Module**: what people switch between, such as Finance or HR. It owns nothing: it is put
  together from any package's Tables and pages. Each package ships a default module, which an
  administrator may change; people may build their own later. It is today's Table `module` field
  and the sidebar's Modules heading.
- **Section**: a heading inside a module's sidebar.
- "App" goes from code, docs and screens (owner: "I don't want the term 'apps' there. People would
  get confused.").

## Decision Outcome

### 1. Walls stay only where installs collide

The test for every wall (owner, 21-Dec-2026, "ok - sounds good"):

> **A wall stays only if it stops two packages breaking each other on install or upgrade.** A wall
> that only stops one package using another package's data, screens or roles comes down, because
> the person's permissions already decide that.

**Kept**, because two packages would otherwise break each other:
- A package's Table names carry its prefix (`todo.task`), and package names avoid the platform's
  reserved names.
- A package's migrations change only its own Tables. An install refuses a Table another package or
  the platform owns.
- A package's files stay inside its folder; its server code is compiled JavaScript.
- The page-version check (`X-Featherbase-App-Version`): a page built for an older version is
  refused, not run against the new one.
- A switched-off package's Tables refuse every request, and search and counts skip them.
- An upgrade never widens a grant an administrator made by hand (`owner_app` stamping), and
  withdraws only grants it made.
- A package's job names and schedules are its own: none registers over another's, and an
  uninstall removes only what its install created.
- A package's scoped Tables and record describers are its own, because they change how every
  reader sees that Table.
- A package hands out only roles it created, never a platform role.

**Taken down**, because only permissions should decide:
- Record pages, previews, reads and roles limited to the package's own Tables and roles.
- Platform Tables reachable only through permissions the package declares.
- Server code, jobs and scoping limited to the package's own Tables.
- A package's Tables hidden from staff in the Admin (#659: the Admin count and the restricted
  shell). The landing is not a wall and stays until modules replace it: someone who uses one
  package still goes straight to it on sign-in (owner, 22-Dec-2026).

The row-by-row list, checked against the code, is in [Appendix A](#appendix-a-the-walls-row-by-row).

**A package may add rules to another package's Table, visibly** (owner: "agreed"). This reverses
ADR 0011's rejection of "apps that rewrite another app's logic", on these terms:
- the rule is declared in the package's `featherbase.json`;
- the Table's settings page lists it under "Rules from other packages";
- every refusal it causes names its package;
- rules run in a fixed order, and the page shows that order;
- when the package is switched off, its rules show as paused and don't run.

The objection in ADR 0011 was hidden rewriting, which makes upgrades painful. A visible, declared,
switchable rule keeps what the objection protected.

### 2. Permissions live in Featherbase roles

The aim (owner, 22-Dec-2026): "move all sorts of permission ideas, role-based access control,
role-level filtering, all of that into the platform, and every app should use this." So when a
package shows another Table's rows, the person's own permission decides, and a package that relied
on the platform's reads ships the grants its people need. Business Roles belong to the platform.

What a person may read or change is decided by their roles, as for any Table. A package is not
forced to declare permissions in `featherbase.json`. A package may still ship default roles and
grants, stamped `owner_app` as today, which an administrator then edits like any other.

### 3. One install per client repository

A client repository has one root `package.json` with npm workspaces and one lockfile. Each
package's version moves into its `featherbase.json`. Migrations stay per package.

### 4. Screens get the platform's UI at run time ("way 3")

**Two tiers:**
- **Tier 1, no screen code.** Most packages draw nothing themselves. The platform's own screens
  (list, form, checklist, board) render them from `featherbase.json`.
- **Tier 2, a custom screen.** A package with its own screen borrows the platform's pieces, the
  same ones the platform's own screens are built from.

**Two packages, by name:**
- **`@featherbase/ui-kit`**: the screen building blocks, all of them: today's Shop Floor whole,
  with its icons, format helpers, sidebar and theme. There is one list, `src/index.ts`, and every
  name in it is public; there are no private components (owner, 22-Dec-2026). Packages already
  borrow far more than a short list would hold: Dash uses the grid, the area picker, the field
  grid, the sentence and the skeleton. A part that is still changing says so in a comment beside
  its export.
- **`@featherbase/sdk`**: everything else a package uses from the platform. That covers the API
  client, start-up and sign-in (today's `app-client` and `AppStart`), plus everything in today's
  `@featherbase/app-sdk` (page addresses, the shapes the platform checks, the server module's
  types). One SDK, not two (owner, 21-Dec-2026). `@featherbase/app-sdk` and
  `@featherbase/shop-floor` go.

**How it works:**
- A package's build leaves `@featherbase/ui-kit`, `@featherbase/sdk`, `react` and `react-dom` out
  (Vite `external`), through a preset the platform provides.
- When the server serves a package's `index.html`, it injects an import map. The map points those
  names at modules the platform serves, and the page loads the platform's stylesheet once.
- There is one copy, shared with the platform's own screens. A UI fix reaches every package at the
  next deploy, with no rebuild and nothing published to npm. The relative paths
  (`file:../../../packages/shop-floor`, the stylesheet's `@source` into the platform) go.

**Settled with it:**
1. **React is one copy.** The platform provides `react` and `react-dom`, and a package's React
   version follows the platform's.
2. **Types only, at build time.** A package needs `.d.ts` files to typecheck. The platform produces
   types only, for the pinned commit. A client repository holds no platform runtime code.
3. **The surface is enforced.** `featherbase validate` refuses an import of a name the two packages
   don't export, so a package depends only on what the platform serves.
4. **Stylesheets.** The platform's stylesheet loads once, in a layer below the package's. A
   package's own Tailwind scans only its own source.
5. **Caching.** The import map's addresses carry the platform's version, so one page never mixes
   old and new modules.
6. **A rename is made outright.** The platform renames or removes a name in one change, with no
   deprecated alias. A client repository is pinned to a platform commit, so nothing breaks until
   it moves the pin; when it does, `featherbase validate` names each import to fix.
7. **Dev and tests.** The platform's dev server serves the same modules (it fits `featherbase start
   --watch`, #1620). A client repository's component tests import the real modules built from the
   pinned commit.

ADR 0029's packing (`tools/pack-app-packages.mjs`) stays only for what still needs it once this
lands, such as `@featherbase/app-test-kit` for packages' platform tests. #1615's build-in-a-copy
step, which exists only because of the relative paths, goes.

## Considered Options

For the walls:
- **Keep every wall as a declaration a sandbox could enforce later** (ADR 0011). Rejected: no
  sandbox is planned, and every wall costs code and refusals now.
- **Take down every wall.** Rejected: the kept walls stop real breakage between two installed
  packages.
- **The collision test above.** Chosen.

For the UI:
- **Bundle the UI package into each package's build** (today, and ADR 0029). Rejected: a fix needs
  a rebuild of every package, and copies drift.
- **Publish the UI package to npm.** Rejected: a second version to keep in step with the pin, a
  publishing step and a token.
- **Supply it at run time through an import map.** Chosen.

## Consequences

- Most packages lose code: no permissions to declare, no own-only workarounds, and no screen at all
  when the platform's screens fit (tier 1).
- The whole UI kit is public, so a package may lean on any part of it. A rename reaches a client
  only when it moves its pin, and `featherbase validate` lists what to change.
- A package can depend on another package's Tables and add rules to them. Review has to read
  `featherbase.json` for that, and the Table's settings page shows it to administrators.
- The words change everywhere: package, module, section. The rename is its own stream of work,
  done last.
- The work lands on main together, from the integration branch `packages-and-modules`, after one
  full CI run (owner, 21-Dec-2026).

## Appendix A: The walls, row by row

Checked against the code at 14b3a8fb3 (21-Dec-2026). Paths are under `apps/server/src`.

| Wall | Where | Verdict |
|---|---|---|
| Table names carry the package's prefix | `runtime-packages.ts`, `app-own-tables.ts` | Keep |
| Package names avoid reserved names | `runtime-packages.ts`, `shared/app-routes.ts` | Keep |
| Migrations change only own Tables | `runtime-migrations.ts` | Keep |
| Install refuses another package's or a platform Table | `table-adoption.ts` | Keep |
| Record describers and previews for own Tables only | `runtime-packages.ts` | Keep |
| Record pages for own Tables only | `runtime-packages.ts` | Take down |
| Approvers, opener, sidebar rows, View/Act as roles: own only | `runtime-packages.ts` | Take down |
| Org chart roles and role bindings: own roles, never a platform role | `runtime-packages.ts`, `permissions.ts` | Keep |
| Platform Tables need permissions the package declares | `runtime-packages.ts` | Take down |
| Validators and destructive guards on own Tables only | `runtime-packages.ts` | Replaced by visible rules (section 1) |
| Base-Table reads only through an administrator's `linked_tables` | `change-proposals.ts` | Take down |
| Authorization dimension and fact Tables must be own | `app-access.ts` | Take down |
| Scoped Tables must be own | `app-scoped-tables.ts` | Keep |
| Jobs read every row, document jobs and notice links: own Tables only | `app-jobs.ts` | Take down |
| Job names and schedules unique; a package removes only its own | `app-jobs.ts`, `apps.ts` | Keep |
| Request Log notes name own Tables only | `runtime-actions.ts` | Take down |
| Dataset load roles: own roles only | `read-only-copy.ts` | Take down |
| Admin counting, the restricted shell, the switcher (#659) | `permissions.ts`, `RestrictedShell.tsx` | Take down; redone as modules |
| Landing in the package a person uses (#659) | `landing.ts` | Keep until modules replace it |
| A switched-off package's Tables refuse | `app-lifecycle.ts`, `search.ts`, `table-counts.ts` | Keep, and close its gap for plain-named Tables |
| Page-version check | `index.ts`, `app-lifecycle.ts` | Keep |
| Files inside the folder, compiled server code, no links | `runtime-packages.ts` | Keep |
| No relative import out of a package; the platform imports no package code | `tools/check-*-imports.mjs` | Keep |
| An upgrade never widens a hand-made grant, and withdraws only its own | `apps.ts`, `runtime-packages.ts` | Keep |
| One scope provider; one install per name; uninstall removes only what it created and is refused while a view stands; no drop of a Table others link to; a rename keeps the prefix | `runtime-packages.ts`, `apps.ts`, `table-engine.ts`, `table-rename.ts` | Keep |

Not walls, so the test doesn't apply: a package names only reads and secrets it declares (a typo
check), and the server-code `documents` helper's limits on system Tables and sub-Tables (platform
limits).

Two defects found while checking, fixed with this work: plain-named Tables a package took over stay
usable while it is switched off, and an uninstall drops its Tables with `cascade`, so it can break
another package's links.
