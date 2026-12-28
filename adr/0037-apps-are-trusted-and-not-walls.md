# ADR 0037: Apps are trusted, an app is not a wall, and its screens come from the platform at run time

**Status:** Accepted (owner, 22 and 23-Dec-2026; merged into one 28-Dec-2026) · **Date:** 2026-12-28 · **Replaces:** ADR 0030 (packages and modules) and ADR 0033 ("app" is the one word), both deleted; git has them · **Supersedes in part:** [ADR 0011](0011-platform-app-instance.md) ("Trust: no sandbox now", guardrail 2, and the rejection of apps that change another app's logic), [ADR 0029](0029-apps-depend-on-named-packages-packed-at-a-commit.md) (how an app's screens get the platform's UI) · **Issue:** [#1866](https://github.com/feather-tools/featherbase/issues/1866)

Sections 1 to 4 keep the numbers they had in ADR 0030, for older pull requests, issues and archived
changes that cite it.

## Context and Problem Statement

**Walls.** ADR 0011 made apps trusted, and asked that everything an app needs be declared, so that a
sandbox could one day enforce the list. By December 2026 that list had grown into walls: an app could
show record pages only for its own Tables, name only its own roles, and so on. Each wall cost code,
tests and a refusal to work around, and none protected anything a person's permissions didn't already
protect. No sandbox is planned, and every app is written by the maintainers or a client's developers
and reviewed as a pull request. The owner, 21-Dec-2026: "apps are not real sandboxes. Apps are more
logical constructs, more like a module. From one app, I can reach out to another app or to the
featherbase, vice versa."

**Screens.** An app's screens bundled their own copy of the platform's UI, so a UI fix reached an app
only when the app was rebuilt and re-pinned.

**The word.** ADR 0030 (22-Dec-2026) also replaced "app" with package, module and section. ADR 0033
(23-Dec-2026) dropped that and kept "app". ADR 0030 still read as current, and an agent sent to it
took up the dropped words. The owner, 28-Dec-2026: "I don't want future confusion by any agent." So
this one ADR states what is in force from both. It changes no rule about apps.

## Words

An app is defined by what a person experiences, not by how it is built.

- **App**: something people open and switch between, such as Tickets, HR or the Admin. It can show
  any Table or page, whoever made it. It is not a wall. A collection such as Merchandise, put
  together from several apps' pages, is an app too; how an administrator puts one together is not
  designed yet.
- **Section**: a heading in an app's sidebar.
- **Featherbase**: the platform underneath. People see one part of it, the **Admin**, which is an
  app like the others.

An app is not called a package or a module, in documents, specs or screens
(`pnpm check:vocabulary`). Nothing is renamed in code: names in code and files stay, such as the
site file's `packages` list ([ADR 0031](0031-one-file-per-site.md)), and so does a Table's Module
field. In this ADR "package" means an npm package.

## Decision Outcome

Three rules go with the word:

1. **You stay in the app you're in.** Opening a record keeps the person there, whoever owns its
   Table. True since #1744 (23-Dec-2026): a record the app has no page for opens inside the app
   (`openspec/specs/app-navigation`). Known gap: the sidebar's word "Starred" opens the platform's
   own Starred page, whose records open in the Admin.
2. **Only a person's permissions limit what they see**, never which app they are in.
3. **An app owns its Tables only for installing and upgrading**, so that two apps can't break each
   other.

### 1. Walls stay only where installs collide

The test for every wall (owner, 21-Dec-2026, "ok - sounds good"):

> **A wall stays only if it stops two apps breaking each other on install or upgrade.** A wall
> that only stops one app using another app's data, screens or roles comes down, because the
> person's permissions already decide that.

**Kept**, because two apps would otherwise break each other:
- An app's Table names carry its prefix (`todo.task`), and app names avoid the platform's reserved
  names.
- An app's migrations change only its own Tables. An install refuses a Table another app or the
  platform owns.
- An app's files stay inside its folder; its server code is compiled JavaScript.
- The page-version check (`X-Featherbase-App-Version`): a page built for an older version is
  refused, not run against the new one.
- A switched-off app's Tables refuse every request, and search and counts skip them.
- An upgrade never widens a grant an administrator made by hand (`owner_app` stamping), and
  withdraws only grants it made.
- An app's job names and schedules are its own: none registers over another's, and an uninstall
  removes only what its install created.
- An app's scoped Tables and record describers are its own, because they change how every reader
  sees that Table.
- An app hands out only roles it created, never a platform role.

**Taken down**, because only permissions should decide:
- Record pages, previews, reads and roles limited to the app's own Tables and roles.
- Platform Tables reachable only through permissions the app declares.
- Server code, jobs and scoping limited to the app's own Tables.
- An app's Tables hidden from staff in the Admin (#659: the Admin count and the restricted shell).

The landing is not a wall and stays: someone who uses one app still goes straight to it on sign-in
(owner, 22-Dec-2026). ADR 0030 kept it "until modules replace it"; a module there is a collection here.

[Appendix A](#appendix-a-the-walls-row-by-row) has the list row by row, with the one wall that is
still up.

**An app may add rules to another app's Table, visibly** (owner: "agreed"). This reverses ADR 0011's
rejection of "apps that rewrite another app's logic", on these terms:
- the rule is declared in the app's `featherbase.json`;
- the Table's settings page lists it under "Rules From Other Apps";
- every refusal it causes names its app;
- rules run in a fixed order, and the page shows that order;
- when the app is switched off, its rules show as paused and don't run.

The objection in ADR 0011 was hidden rewriting, which makes upgrades painful. A visible, declared,
switchable rule keeps what the objection protected.

### 2. Permissions live in Featherbase roles

The aim (owner, 22-Dec-2026): "move all sorts of permission ideas, role-based access control,
role-level filtering, all of that into the platform, and every app should use this." Business Roles
belong to the platform. How an app reads another Table's rows for a person is still open with the
owner (draft #1634), and gets its own ADR.

What a person may read or change is decided by their roles, as for any Table. An app is not forced
to declare permissions in `featherbase.json`. It may still ship default roles and grants, stamped
`owner_app`, which an administrator then edits like any other.

### 3. One install per client repository

A client repository has one root `package.json` with npm workspaces and one lockfile. Each app's
version lives in its `featherbase.json`. Migrations stay per app.

### 4. Screens get the platform's UI at run time ("way 3")

**Two tiers:**
- **Tier 1, no screen code.** The platform's own screens (list, form, checklist, board) render most
  apps from `featherbase.json`.
- **Tier 2, a custom screen.** An app with its own screen borrows the platform's pieces, the same
  ones the platform's own screens are built from.

**Two npm packages, by name:**
- **`@featherbase/ui-kit`**: the screen building blocks, all of them, with the icons, format
  helpers, sidebar and theme. There is one list, `src/index.ts`, and every name in it is public;
  there are no private components (owner, 22-Dec-2026). A part that is still changing says so in a
  comment beside its export.
- **`@featherbase/sdk`**: everything else an app uses from the platform: the API client, start-up
  and sign-in, page addresses, the shapes the platform checks, the server module's types. One SDK,
  not two (owner, 21-Dec-2026).

**How it works:**
- An app's build leaves `@featherbase/ui-kit`, `@featherbase/sdk`, `react` and `react-dom` out (Vite
  `external`), through a preset the platform provides, `@featherbase/sdk/vite`.
- When the server serves an app's `index.html`, it injects an import map. The map points those names
  at modules the platform serves, and the page loads the platform's stylesheet once.
- There is one copy, shared with the platform's own screens. A UI fix reaches every app at the next
  deploy, with no rebuild and nothing published to npm. No app reaches the platform by a relative
  path.

**Settled with it:**
1. **React is one copy.** The platform provides `react` and `react-dom`, and an app's React version
   follows the platform's.
2. **Types only, at build time.** An app needs `.d.ts` files to typecheck. The platform produces
   types only, for the pinned commit. A client repository holds no platform runtime code, except the
   preset its build runs and, since #1675, one file of the kit's formatters for server code, where
   there is no import map.
3. **The surface is enforced.** `featherbase validate` refuses an import of a name the two packages
   don't export, so an app depends only on what the platform serves.
4. **Stylesheets.** The platform's stylesheet loads once, in a layer below the app's. An app's own
   Tailwind scans only its own source.
5. **Caching.** The import map's addresses carry the platform's version, so one page never mixes old
   and new modules.
6. **A rename is made outright.** The platform renames or removes a name in one change, with no
   deprecated alias. A client repository is pinned to a platform commit, so nothing breaks until it
   moves the pin; when it does, `featherbase validate` names each import to fix.
7. **Dev and tests.** The platform's dev server serves the same modules (it fits `featherbase start
   --watch`, #1620). A client repository's component tests import the real modules built from the
   pinned commit: `@featherbase/app-test-kit` carries their source (#1675).

ADR 0029's packing (`tools/pack-app-packages.mjs`) stays only for what still needs it: the types
above, and `@featherbase/app-test-kit` for apps' platform tests.

## Considered Options

For the walls:
- **Keep every wall as a declaration a sandbox could enforce later** (ADR 0011). Rejected: no
  sandbox is planned, and every wall costs code and refusals now.
- **Take down every wall.** Rejected: the kept walls stop real breakage between two installed apps.
- **The collision test above.** Chosen.

For the UI:
- **Bundle the UI into each app's build** (before, and ADR 0029). Rejected: a fix needs a rebuild of
  every app, and copies drift.
- **Publish the UI to npm.** Rejected: a second version to keep in step with the pin, a publishing
  step and a token.
- **Supply it at run time through an import map.** Chosen.

For the word:
- **Package, module and section, everywhere** (ADR 0030): a package is what builders install, a
  module what people switch between. The owner wanted "app" gone because "the name was too tightly
  interpreted by claude, causing many design level issues". Rejected on 23-Dec-2026, before the rename
  began. It would touch about 300 code files, where "package" and "module" already mean something
  else, and the owner did not reach for the new words: "It's much easier for me to say tickets as an
  app". And: "Renaming is mere cosmetic and could cause a lot of problems." It would not have fixed
  the other cause, the glossary, which said an app "reaches the platform only through declared
  extension points".
- **The new words in documents and screens only.** Rejected: two words for one thing.
- **Keep "app", with a new meaning.** Chosen. The wall that mattered most to the owner was never the
  word: "in the tickets, when I have a table that is living in Featherbase, when I click on that, it
  takes me to Featherbase, which I don't want." Rule 1 answers it.

## Consequences

- Most apps lose code: no permissions to declare, no own-only workarounds, and no screen at all when
  the platform's screens fit (tier 1).
- An app may lean on any part of the UI kit. A rename reaches a client only when it moves its pin.
- An app can depend on another app's Tables and add rules to them. Review has to read
  `featherbase.json` for that, and the Table's settings page shows it to administrators.

## Appendix A: The walls, row by row

The verdicts, checked against the code at 14b3a8fb3 (21-Dec-2026). The walls marked "Take down" came
down in #1632, except the one marked "Still up". Paths are under `apps/server/src` unless they say
otherwise.

| Wall | Where | Verdict |
|---|---|---|
| Table names carry the app's prefix | `runtime-packages.ts`, `app-own-tables.ts` | Keep |
| App names avoid reserved names | `runtime-packages.ts`, `packages/shared/src/app-routes.ts` | Keep |
| Migrations change only own Tables | `runtime-migrations.ts` | Keep |
| Install refuses another app's or a platform Table | `table-adoption.ts` | Keep |
| Record describers and previews for own Tables only | `runtime-packages.ts` | Keep |
| Record pages for own Tables only | `runtime-packages.ts` | Take down |
| Approvers, opener, sidebar rows, View/Act as roles: own only | `runtime-packages.ts` | Take down. The opener is given to people, so it is never a platform role |
| Org chart roles and role bindings: own roles, never a platform role | `runtime-packages.ts`, `permissions.ts` | Keep |
| Platform Tables need permissions the app declares | `runtime-packages.ts` | Take down |
| Validators and destructive guards on own Tables only | `runtime-packages.ts` | Replaced by visible rules (section 1) |
| Base-Table reads only through an administrator's `linked_tables` | `change-proposals.ts` | Take down. **Still up**: how these reads run is open with the owner (section 2, #1634) |
| Authorization dimension and fact Tables must be own | `app-access.ts` | Take down |
| Scoped Tables must be own | `app-scoped-tables.ts` | Keep |
| Jobs read every row, document jobs and notice links: own Tables only | `app-jobs.ts` | Take down |
| Job names and schedules unique; an app removes only its own | `app-jobs.ts`, `apps.ts` | Keep |
| Request Log notes name own Tables only | `runtime-actions.ts` | Take down |
| Dataset load roles: own roles only | `read-only-copy.ts` | Take down |
| Admin counting, the restricted shell, the switcher (#659) | `permissions.ts`, `apps/web/src/pages/RestrictedShell.tsx` | Take down |
| Landing in the app a person uses (#659) | `landing.ts` | Keep for now (section 1) |
| A switched-off app's Tables refuse, plain-named ones it took over too | `app-lifecycle.ts`, `search.ts`, `table-counts.ts` | Keep |
| Page-version check | `index.ts`, `app-lifecycle.ts` | Keep |
| Files inside the folder, compiled server code, no links | `runtime-packages.ts` | Keep |
| No relative import out of an app; the platform imports no app code | `tools/check-*-imports.mjs` | Keep |
| An upgrade never widens a hand-made grant, and withdraws only its own | `apps.ts`, `runtime-packages.ts` | Keep |
| One scope provider; one install per name; uninstall removes only what it created and is refused while a view stands or another app's Table links to one of its own; no drop of a Table others link to; a rename keeps the prefix | `runtime-packages.ts`, `apps.ts`, `table-engine.ts`, `table-rename.ts` | Keep |

Not walls, so the test doesn't apply: an app names only reads and secrets it declares (a typo
check), and the server-code `documents` helper's limits on system Tables and sub-Tables (platform
limits).
