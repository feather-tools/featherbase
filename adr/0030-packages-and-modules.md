# ADR 0030: Packages and modules: trusted packages, walls only where installs collide, screens from the platform at run time

**Status:** Proposed · **Date:** 2026-12-21 · **Supersedes in part:** [ADR 0011](0011-platform-app-instance.md) ("Trust: no sandbox now", guardrail 2, and the rejection of apps that change another app's logic), [ADR 0029](0029-apps-depend-on-named-packages-packed-at-a-commit.md) (how an app's screens get the platform's UI) · **Epic:** [#1570](https://github.com/feather-tools/featherbase/issues/1570)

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
- An upgrade never widens a grant an administrator made by hand (`owner_app` stamping).

**Taken down**, because only permissions should decide:
- Record pages, previews, reads and roles limited to the package's own Tables and roles.
- Platform Tables reachable only through permissions the package declares.
- Server code, jobs and scoping limited to the package's own Tables.
- A package's Tables hidden from staff in the Admin (#659: the Admin count, own-pages landing and
  the restricted shell).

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
- **Tier 2, a custom screen.** A package with its own screen borrows a small, named set of the
  platform's pieces.

**Two packages, by name:**
- **`@featherbase/ui-kit`**: the screen building blocks. It starts with what packages use today:
  - Button, TextInput, Select, Card, PageHeader, Notice, EmptyState and DataList;
  - RecordLink, StatusPill, Chip, SearchInput, Field and Segmented;
  - toasts, the format helpers, the sidebar and the theme.
  Everything else in today's Shop Floor stays private to the platform, so it can be fixed and
  reshaped. The set grows only on purpose.
- **`@featherbase/sdk`**: everything else a package uses from the platform. That covers the API
  client, start-up and sign-in (today's `app-client` and `AppStart`), plus everything in today's
  `@featherbase/app-sdk` (page addresses, the shapes the platform checks, the server module's
  types). One SDK, not two (owner, 21-Dec-2026). `@featherbase/app-sdk` and
  `@featherbase/shop-floor` go.

**How it works:**
- A package's build leaves `@featherbase/ui-kit`, `@featherbase/sdk`, `react` and `react-dom` out
  (Vite `external`), through a preset the platform provides.
- When the server serves a package's `index.html`, it injects an import map. The map points those
  four names at modules the platform serves, and the page loads the platform's stylesheet once.
- There is one copy, shared with the platform's own screens. A UI fix reaches every package at the
  next deploy, with no rebuild and nothing published to npm. The relative paths
  (`file:../../../packages/shop-floor`, the stylesheet's `@source` into the platform) go.

**Settled with it:**
1. **React is one copy.** The platform provides `react` and `react-dom`, and a package's React
   version follows the platform's.
2. **Types only, at build time.** A package needs `.d.ts` files to typecheck. The platform produces
   types only, for the pinned commit. A client repository holds no platform runtime code.
3. **The surface is enforced.** `featherbase validate` refuses an import of a name the two packages
   don't export, so no package comes to depend on private parts.
4. **Stylesheets.** The platform's stylesheet loads once, in a layer below the package's. A
   package's own Tailwind scans only its own source.
5. **Caching.** The import map's addresses carry the platform's version, so one page never mixes
   old and new modules.
6. **Changing an exposed name is a breaking change.** It is made in three steps: add the new name
   beside the old and mark the old one deprecated; move every package in the client repositories;
   then remove the old name.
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
- The platform's exposed UI is a promise. It is kept small, and changed only in the three steps
  above.
- A package can depend on another package's Tables and add rules to them. Review has to read
  `featherbase.json` for that, and the Table's settings page shows it to administrators.
- The words change everywhere: package, module, section. The rename is its own stream of work,
  done last.
- The work lands on main together, from the integration branch `packages-and-modules`, after one
  full CI run (owner, 21-Dec-2026).

## Appendix A: The walls, row by row

Checked against the code at 14b3a8fb3.

_(The row-by-row list is added once each row has been checked against the code.)_
