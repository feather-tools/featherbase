## Why

ADR 0030 (packages and modules) keeps a wall between packages only if it stops two packages breaking each other on install or upgrade. The rest were reviewed one by one (21-Dec-2026, against main 14b3a8fb3) and stopped people from doing things their roles already allowed: a package could name only its own roles, its own pages, its own Tables. After this change, a person's roles decide what they may read or change, whichever package asks. The kept walls had two holes: a plainly named Table a package adopted stayed in use while the package was switched off, and uninstalling dropped Tables other Tables still link to.

## What Changes

- A package may name any role as approver, sidebar-row role, View as or Act as role, and dataset load role. Its access opener may be any role except a platform role. Act as must be a different role from View as.
- A record page may be declared for any Table, at any page of this site. A tab may lead to any page of this site, though not to another site.
- An action on one of Featherbase's own Tables needs no permission declared by the package; the person's permissions decide.
- Authorization dimension and fact Tables may be any local Table (stored here, not a platform Table). Their columns are checked when used.
- A job may read every row of any stored, non-platform Table. A document job may read any Table as each owner, and a notice may link a row of any Table. noteRecord takes any Table.
- A package's Tables count towards the Admin like any other Table's, so a person whose grant is on them can open the Admin. #659's landing stays until modules replace it (owner, 22-Dec-2026): someone whose own roles reach only a package with pages of its own still goes straight to it on sign-in.
- **Rules from other packages**: a package may add a validator or a destructive guard to a Table that is not its own. It declares each in `featherbase.json` `rules`, with a line saying what it checks or refuses. Rules run after the Table's own rules, by package name. Each refusal begins "Rule from <package>:". A switched-off package's rules pause. `GET /api/table_def/:name/rules` lists them for the Table's settings page.
- Defects in kept walls: a plain-named Table a package adopted refuses while the package is off; uninstall refuses while another Table links to one of the package's Tables.

Not in this change: base-Table reads still need the instance's `linked_tables` (row 12 of the review). Whether those reads should run as the person or stay as the platform is an open question with the owner. The panel on the Table settings page belongs to the list-view stream.

## Capabilities

### Modified Capabilities

- `permissions-and-roles`: a package's Tables open the administration like any Table's.
- `app-navigation`: a declared sidebar row may name any role.
- `trusted-runtime-packages`: tabs, rules from other packages, adopted Tables while off, uninstall and links, what a package may name.
- `transactional-runtime-actions`: platform Tables need no package permission declaration.

## Impact

- `apps/server/src/runtime-packages.ts`, `app-access.ts`, `app-jobs.ts`, `runtime-actions.ts`, `read-only-copy.ts`, `permissions.ts`, `landing.ts`, `waiting-for-access.ts`, `app-lifecycle.ts`, `meta.ts`, `table-engine.ts`, `apps.ts`, `controllers.ts`, `table-def-routes.ts`, new `package-rules.ts`.
- `packages/shared/src/app-routes.ts`; `apps/web/src/lib/access-request.ts`, `apps/web/src/pages/RestrictedShell.tsx`.
