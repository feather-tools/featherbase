# Getting started

Everything needed to run Featherbase on your own machine: install, first sign-in,
configuration, reset, named client instances, optional apps, the prototype
server and connecting an agent. For a hosted deployment see [DEPLOY.md](DEPLOY.md).


Start with **Featherbase alone**. No example, client or test apps are built or
installed by the default startup. Choose apps deliberately afterwards; an
existing database keeps the apps and data you already installed.

### Windows, from a bare machine

1. Install [Node 26.13.0 LTS (Lithium)](https://nodejs.org/en/download) using the Windows `.msi`
   installer and [Git](https://git-scm.com/download/win). Use their default options.
2. Open PowerShell **as Administrator**. Node 26 does not bundle Corepack;
   install it, then enable pnpm:

   ```powershell
   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
   npm install --global corepack@0.36.0
   corepack enable
   ```

   Answer `Y` if PowerShell asks about the execution policy.
3. Install [PostgreSQL](https://www.postgresql.org/download/windows/).
   Leave port `5432`, choose password `postgres` for this local trial, and skip
   Stack Builder. In Administrator PowerShell, check `Get-Service postgresql*`;
   if stopped, run `Start-Service postgresql*`.
4. Close that window. Open normal PowerShell and clone into a short path:

   ```powershell
   git config --global core.longpaths true
   mkdir C:\work
   cd C:\work
   git clone https://github.com/feather-tools/featherbase.git
   cd featherbase
   ```

5. Install dependencies, register this checkout's command once, then prepare
   the platform and start it:

   ```powershell
   pnpm install
   npm link --offline --ignore-scripts --package-lock=false
   featherbase
   featherbase setup
   featherbase start
   ```

   If Corepack asks to download the pinned pnpm, approve it during installation.
   Subsequent Featherbase commands do not ask interactive setup questions.

If your PostgreSQL password differs, create `.env.local` before setup:

```powershell
Set-Content .env.local "DATABASE_URL=postgres://postgres:YOUR_PASSWORD@127.0.0.1:5432/featherbase"
```

URL-encode symbols in the password (`@` becomes `%40`, `#` becomes `%23`).
Keep credentials out of Git. These Windows instructions are not tested: no CI job runs on Windows.

**Start clean:** stop Featherbase, preview with `featherbase reset`, then run
`featherbase reset --yes; if ($LASTEXITCODE -eq 0) { featherbase setup }` in PowerShell.

### macOS and Linux

Install [Git](https://git-scm.com/downloads), [Node 26.13.0 LTS (Lithium)](https://nodejs.org/en/download)
and local PostgreSQL. On macOS, `brew install postgresql@18` then
`brew services start postgresql@18`. On Linux, use your distribution's package
and start its PostgreSQL service.

Create the local login if your installation lacks it:

```bash
# macOS / Homebrew
createuser -s postgres
psql postgres -c "ALTER USER postgres PASSWORD 'postgres'"

# Linux
sudo -u postgres psql -c "ALTER USER postgres PASSWORD 'postgres'"
```

Or put your own connection URL in `.env.local` (see `.env.example`). Then:

```bash
npm install --global corepack@0.36.0
corepack enable
git clone https://github.com/feather-tools/featherbase.git
cd featherbase
pnpm install
npm link --offline --ignore-scripts --package-lock=false
featherbase
featherbase setup
featherbase start
```

**Start clean (macOS and Linux):** stop Featherbase, preview with `featherbase reset`,
then run `featherbase reset --yes && featherbase setup`.

`npm link` registers **this clone**, not a published package or another download.
Run it once after installing dependencies; relink if you move the clone or want
to select a different checkout. The command reads that checkout's `.env.local`,
even when you invoke it from another folder. No shell/profile edits are needed.

If registration is unavailable (for example your global npm directory is not
writable), skip it and use the equivalent commands **from the checkout**:

```bash
pnpm featherbase setup
pnpm featherbase start
pnpm --silent featherbase health --json
```

If registration succeeded but your shell cannot find `featherbase`, reopen the
terminal or use this fallback. Do not run the platform itself as administrator
just to work around global-command permissions.

### Sign in and explore

Start prints the sign-in address (normally http://localhost:5173/featherbase/login).
Sign in as `Administrator` with password `admin`, **development only**. Follow
the welcome guide for personal administrator setup. Apps and shared-instance
readiness are separate choices, not prerequisites for exploring locally.
Ctrl-C stops both servers. Setup is safe to repeat: it creates the local database
if missing, runs pending platform migrations, and preserves existing data.

From a second terminal:

```bash
featherbase health
featherbase health --json
```

Health reuses the server's checks. Exit `0` means ready to explore; exit `1`
means an operational fault or missing required setup. Optional configuration is
reported separately. With the pnpm fallback, add `--silent` when stdout must
be only JSON. Help needs no database: `featherbase --help`, or add `--help`
to any action.

### Prototype a screen

A prototype is a page in a real local Featherbase, made of the same parts as
every built screen, with made-up data. It is not a drawing: the sidebar, the top
bar and the signed-in person are the site's own. One command starts it:

```bash
pnpm prototype starter
```

It needs what `pnpm dev` needs (Node, pnpm, a local Postgres). It starts a
scratch site of this checkout's own, with its own database
(`featherbase_prototype_<checkout>`) and its own two ports, fills it with the
site's made-up data, and prints the address. From nothing that takes about half
a minute. Sign in once as Administrator / admin. A client site's
own sign-in methods (a staff service, Google) are switched off on this scratch
site, so nothing typed there reaches a real service. Run it again while the site is
up and it only prints the address. Ctrl-C stops the site.

**A platform screen** is one file: copy `apps/web/src/prototypes/starter.tsx` to
`<name>.tsx` and open `pnpm prototype <name>`. Its default export is the screen;
the page updates as you save. It is drawn in the Admin's frame, under a strip that
says it is a prototype and switches between the states a screen is agreed in:
populated, empty, loading, failed and no access (also `?state=empty` in the
address). Give the screen its made-up rows through `usePrototypeRows`, so that
Empty shows its empty state. A prototype exists in development only: a
production build has none.

**An app's screen** is prototyped in the app's own code, on the issue's branch:
`pnpm prototype --watch <app>` rebuilds the app on each save; refresh to see it.
For another site, add `--site <client>/<site>`, and in a client's repository
`--client-folder`, as for `pnpm dev`.

**Only the kit's parts.** A prototype imports React, `@featherbase/ui-kit`, the
shared names (`shared`) and its own neighbours in the folder (`./route-panel`),
nothing else. Look a part up in Storybook first
(`pnpm --filter web exec storybook tools docs list`). A control drawn by hand, a
colour written out or a `style=` fails `apps/web/test/prototypes-guard.test.ts`,
and the command says so. When the kit lacks a part, build it from the nearest
parts the kit has inside `<NotInKit part="…">`: the page marks it, the command
lists it, and it is decided once, as a shared part.

**Before showing it**, run:

```bash
pnpm prototype <name> --check
```

It opens the prototype in a headless browser in every state, saves a picture of
each under `.prototypes/<name>/`, and fails when the page logs an error or the
file breaks a rule. To hand the prototype to someone without the code, or to
read it on a tablet:

```bash
pnpm prototype <name> --file
```

writes `.prototypes/<name>/<name>.html`: the same page with the server's answers
recorded into it, one file, no server. It shows what was recorded; nothing in it
is saved.

A prototype proves the look and the flow, not permissions, saving or what
happens when two people change one record. Those are proved when the screen is
built, by its tests.

### Configuration and troubleshooting

All actions use `.env.local` at the repository root. Real environment
variables win; blank values use defaults. Default database: `featherbase` on
`127.0.0.1:5432`, user/password `postgres`; API port `8000`, web port `5173`.
Setup, start and reset are local-development operations, not production deployment.
Health can inspect the environment selected by the operator without mutating it.

### Check apps and sites without a database

`featherbase validate [path…] [--since <commit>] [--json]` checks every app
(`package.json` + `featherbase.json`, which states the app's `version`) and site (`sites/<site>.json`) under the
paths from their files alone: no database, no browser, no app code. Each app is
read as install reads it, so its upgrade steps replay to its declaration; each
site's apps, settings and linked Tables are checked. `--since` also
lists what changed since that commit and needs an owner: grants, steps that
destroy data, ways of signing in. Exit `0` means valid, `1` means errors.

### Make an app, and ask whether it is ready

`featherbase make:app <name>` in the folder that holds your apps writes an app that installs as it is, and what such a
folder needs once (see [One install per repository](#one-install-per-repository)). `make:table`, `make:column`, `make:page`,
`make:action`, `make:read` and `make:step` add to an app: the declaration, the code, a test, and the version and upgrade step
when the app is on the main branch already. `featherbase make --help` lists them.

`featherbase doctor` says whether the apps are ready: `validate`, the versions against the main branch, and each app's own
typecheck and tests, with what to do next for each finding. Agents read the same in the guide that comes with
`@featherbase/sdk` (`agent/SKILL.md`).

### Reset only the selected local instance

`featherbase reset [<client>/<site>] [--yes]` uses the same database selection
as start: no name defaults to `featherbase`; `made_up_client/tickets-only` defaults to
`featherbase_made_up_client_tickets-only`. An explicit `DATABASE_URL` overrides either default.
Without `--yes`, reset prints the database, absolute storage path and file count,
changes nothing and exits `1`. Confirmation removes that database and isolated
uploads only, then says `Next: featherbase setup`; setup is never automatic.
For a named instance, use `featherbase start <client>/<site>` afterwards to
prepare and install its declared apps again.

Reset requires a loopback database URL without query options, a development
process environment and the database's actual persisted `development` stamp.
It refuses unstamped, test, staging and production databases even when the process
says development; there is no override. Stop connected servers or database clients
first: refusal lists PostgreSQL backend PIDs and application names, and kills nothing.

Local commands now select uploads under `apps/server/storage/instances/<identity>`,
where identity derives from the selected host, port and database, not the login
password. Routing query overrides (`host`, `port`, `database`) are refused by every
local command before assigning storage; put these in the URL authority/path.
Non-routing options such as `sslmode` retain their setup/start/health semantics.
Setup prints the absolute path. Different local databases no longer share
uploads. **Existing uploads under `apps/server/storage/public` and `private` are
not moved, copied or deleted**: another database may still use them. Existing File
records will not find those old files in the new isolated directory. To continue
using an old database with its old uploads, explicitly set `FILE_STORAGE_DIR` in
`.env.local` to that old folder's absolute path. This retains the old shared-storage
behavior, so reset refuses it. Unset that override only when deliberately choosing
the new isolated storage and a clean reset. No legacy-file ownership is inferred
from one database's records. Hosted storage configuration is unchanged.

Reset also refuses custom storage paths and symbolic links rather than assume
ownership. A database drop and filesystem deletion cannot be one transaction;
if filesystem permissions prevent cleanup after the drop, the command fails and
reports that no setup ran. Keep the printed path when diagnosing that failure.

| Problem | Next action |
|---|---|
| `corepack` not found | Use Node 24, or install Corepack with `npm install -g corepack`. |
| `corepack enable` fails with permissions | Use Administrator PowerShell on Windows. |
| Postgres cannot be reached | Start PostgreSQL, then repeat setup. |
| Postgres refuses the login | Set the correct `DATABASE_URL` in `.env.local`. |
| A port is already in use | Stop the earlier instance or choose `API_PORT` / `WEB_PORT` in `.env.local`. |
| Windows paths too long | Enable Git long paths and clone into a short folder such as `C:\work`. |
| Health reports a fault | Follow that check's next action, then rerun health. |

### Explicit opt-in: a named client site

The development shortcut `pnpm dev` also starts only Featherbase. To build,
install and configure the apps of a named site, name it explicitly:

```bash
featherbase start made_up_client/tickets-only
```

The `pnpm dev made_up_client/tickets-only` shortcut does the same. A named site
is one file, `client-apps/<client>/sites/<site>.json` (below). This repository holds
only `made_up_client/tickets-only`; a client's own sites live in the client's repository.
Its `packages` name each app the way a repository of its own does (below): a
folder of `client-apps/<client>/`, as in `"dash"`, or `"platform:<path>"` for
an app of the platform's source, as in `"platform:example-apps/tickets"`.
Here `<client>` is the repository's name: the folder's, with no
`featherbase-repo.json` needed. They default to database
`featherbase_<client>_<site>`, unless `DATABASE_URL` overrides it. A
database left under the name it had before, `fb_<client>_<site>`, is
renamed on the next start or setup, its uploads folder with it (rename it back
to undo). If it is in use, start stops and prints the `ALTER DATABASE` to run
once it is free. Its apps are built/installed and its settings are applied,
with its `local` environment on top.
`--environment dev` applies a different environment's; `--made-up-data`, for a
site whose file declares a `madeUpData` script, is local-only and
substitutes made-up app secrets. It never connects to a warehouse.
Every start of a named site checks that each of its apps is installed and
active and that its page serves (or, for an app Administrator is not admitted
to, that it sends them to the "not available" page), and says so in its last
lines. A failed check is printed but leaves the servers running, to look into it.
`--check` runs the same check and then stops, for either base or named sites:
exit 0 means it passed.

### One file per site

A site is what people visit: its apps and its settings, in one file
([ADR 0031](../adr/0031-one-file-per-site.md)). It runs as several
environments (`local`, `dev`, `staging`, `production`), each with its own
address and database:

```json
{
  "packages": ["dash", "platform:example-apps/tickets"],
  "settings": { "System Settings": { "privacy_notice": { "file": "../docs/privacy-notice.md" } } },
  "environments": {
    "local": { "settings": {} },
    "dev": { "settings": {} },
    "staging": { "settings": {} },
    "production": { "settings": {} }
  },
  "madeUpData": "dash/scripts/seed-made-up.mts"
}
```

`settings` applies everywhere; an environment lists only what differs. A secret
is never in the file: name its variable, `{ "env": "NAME" }`. A `{ "file": … }`
value is read from beside the site file, anywhere in its repository, so the
privacy notice and the site's setup notes live in the repository's `docs/`.

A repository in the layout before this one, a folder per site under
`instances/` with `instance.json` and `instance-settings.json`, is refused by
every command, naming what to change. To move one, for each
`instances/<site>/` write `sites/<site>.json`:

1. `"packages"`: the list `instance.json` called `"apps"`.
2. `"settings"` and `"environments"`: those of `instance-settings.json`, with
   `"prod"` renamed `"production"`.
3. `"madeUpData"`, if `instance.json` had one.
4. Move `instance.md` and the privacy notice into `docs/`, point the notice's
   `{ "file": … }` at `../docs/<its name>`, and remove `instances/`.

Then run `featherbase validate` from the repository's root.

### Working on one app

A start builds an app only when what it is built from changed since its last
build: its own files (not `node_modules` or `dist`), its lockfile, the platform
folders its `package.json` names by `file:`, and, for a client's own app, the
platform packages packed for it. An app that did not change says "unchanged
since its last build, not built again". Every listed app is still installed:
the site is one database, and an app that is not installed refuses its
Tables. Remove an app's `dist` to have it built anyway.

To see your edits as you make them, name the app you are working on:

```bash
featherbase start --watch todo
```

Start then keeps running and rebuilds that app each time you save one of its
files; refresh the page to see the change. Nothing restarts: the server reads
an app's page from its build on every request, and a rebuild keeps the app's
version, so the open page is not refused as stale. A build that fails is
printed and the page keeps the last one. A change to the app's server code is
built too, but the server loaded that code once: start again to load it, as
start says. `--watch` takes the app's name or its entry in the site file,
and does not go with `--check`.

### A client whose apps are in a repository of their own

A client's apps may live in a repository of their own, its root holding what
`client-apps/<client>/` holds here: one folder per app, `sites/`, and a
`featherbase-repo.json` that gives the repository its name:

```json
{ "name": "acme" }
```

The name is what `<client>` is above: the first half of each site's name
(`acme/main`), the local database (`featherbase_acme_main`), the image's place for the
site file (`client-apps/acme/sites/main.json`, which `FEATHERBASE_INSTANCE=acme/main`
finds). It is lowercase letters, digits and
`_`, starting with a letter. `featherbase validate` refuses a repository with
no `featherbase-repo.json` or with a name that is not one of those, and the
image build refuses a site named for another repository.

Its site file's `packages` names each app by its folder in that repository, and an
app of the platform with `platform:`:

```json
{ "packages": ["company-assets", "tickets", "platform:example-apps/tickets"] }
```

A path is read from the repository's root, the folder holding `sites/`.
An absolute path, a path that leaves the repository (`../…`), a `platform:`
path with no app there, and a folder with no `featherbase.json` are refused,
naming the entry. `madeUpData` names its script the same way. Local start, the
image build and `featherbase validate` all read the site file with
`tools/site-file.mjs` and its entries with `tools/instance-apps.mjs`.

Entries once named each app by its place in a platform checkout
(`client-apps/<client>/<app>`, `example-apps/tickets`). That form is no longer
read: such an entry is refused with the form to write instead (`"<app>"`, or
`"platform:example-apps/tickets"`).

Run `featherbase start` from that repository's root, using this checkout's
command:

```bash
cd ~/work/acme-apps
node ~/work/featherbase/tools/featherbase.mjs start            # its only site
node ~/work/featherbase/tools/featherbase.mjs start acme/main  # or name one
```

(`featherbase start` works the same once the command is on your path, for
example after `pnpm link --global` in this checkout. A client repository can
then add `"start": "featherbase start"` to its `package.json`.)

With no name, start takes the repository's only site, named from its
`featherbase-repo.json`. With more than one,
it asks which, keeps the answer for that folder in
`~/.config/featherbase/chosen-instances.json` and starts it; the next start uses
it without asking. `--choose` asks again; naming a site always wins and
changes nothing kept. Elsewhere, `--client-folder <folder>` names the repository
(also for `featherbase reset`). A site the folder lacks is refused, naming
the ones it has.

### One install per repository

A client's repository is one npm install (ADR 0037 §3, #1625): a root
`package.json` whose workspaces are its apps, and one `package-lock.json`
beside it. Start runs `npm ci` there when that lockfile changed, then builds
each app the site lists where it is, and serves it from there. The image
build does the same, from the same lockfile. A `client-apps/<client>/` kept in
a platform checkout is laid out the same way.

```text
acme-apps/
  package.json          { "private": true, "workspaces": ["board", "todo"] }
  package-lock.json     the one lockfile
  .featherbase/         the platform's packages at the pinned commit, committed
  board/  todo/         a package.json each, and no lockfile of their own
  sites/  docs/  featherbase-repo.json
```

An app's page gets React, `@featherbase/ui-kit` and `@featherbase/sdk`
from the platform when it runs. Its build leaves them out through the SDK's
Vite preset (`featherbasePackage()` from `@featherbase/sdk/vite`), so the
repository holds only their types. Those come as tarballs in `.featherbase/`,
packed from the platform's source at the commit the repository pins, and each
app names them as `file:../.featherbase/<tarball>`:

```json
"dependencies": {
  "@featherbase/sdk": "file:../.featherbase/featherbase-sdk.tgz",
  "@featherbase/ui-kit": "file:../.featherbase/featherbase-ui-kit.tgz"
}
```

Outside a page there is no import map. So a component test gets the kit's
and the SDK's real code from `@featherbase/app-test-kit`, which carries their
source: name it as a devDependency
(`"@featherbase/app-test-kit": "file:../.featherbase/featherbase-app-test-kit.tgz"`).
The preset points both names at that source under Vitest, with the app's
own copy of React, so one `vite.config` serves the page build and the tests.
A server bundle that imports a formatter (`fmtINR`, `fmtCount` and the others
in `format.ts`) gets code from the kit's tarball, which carries that one file,
bundled. Start and the image build refuse a tarball packed from other
formatters than the platform's, so a number never reads differently in a job
than on a page.

When the repository moves its pinned platform commit, pack again and record
the new tarballs in the lockfile, in the same commit as the new pin. It is
`npm update`, naming the packed packages: `npm install` keeps the checksums
of the old tarballs, which carry the same version. Start and the image build
refuse a tarball the lockfile was not written for, naming the command.

```bash
cd ~/work/featherbase && git checkout <the new commit> && pnpm install
pnpm apps:pack ~/work/acme-apps/.featherbase
cd ~/work/acme-apps && npm update @featherbase/sdk @featherbase/ui-kit @featherbase/app-test-kit
```

The same `apps:pack` brings the platform's **shared Claude skills** of that
version (#1648), `explain-diff` first: each skill `tools/shared-skills.mjs` lists is copied, as
plain files, into the repository's `.claude/skills/<name>/`, and
`.featherbase/shared-skills.json` records the platform commit and each file's
checksum. Commit them with the tarballs; whoever pulls has the skills, cloud
sessions too. A shared skill is changed only in Featherbase: start and the
image build refuse one edited by hand, naming the file. The repository's own
skills are never touched. A folder of its own with a shared skill's name is
refused, not overwritten, and a skill the platform stops sharing is removed
when it was not edited.

A repository laid out the way it was before, with a lockfile in each app
and no root `package.json`, is refused by start and by the image build, saying
what to change: add the root `package.json`, remove each app's
`package-lock.json` and `node_modules`, and run `npm install` at the root.

Advanced administration is grouped by purpose:

```bash
featherbase advanced --help
featherbase advanced people --help
featherbase advanced apps install-app <explicit-app-name>
```

From a checkout, an app is found only on `FEATHERBASE_APP_PATHS`. To try Tickets,
build it with `pnpm apps:prepare`, then set
`FEATHERBASE_APP_PATHS='["<absolute checkout>/example-apps/tickets"]'` for both
`install-app tickets` and `start`. Tickets opens for everyone who signs in; its
**Tickets Support** role is given on a Person. The default image already carries
Tickets on that path.

There is no public marketplace or automatic download of unreviewed code.

### Explicit opt-in: Feather Tickets

Tickets is a separate product app in `example-apps/tickets`. Build it with `npm ci --prefix example-apps/tickets` followed by
`npm run build --prefix example-apps/tickets`. Add that folder's absolute path
to the JSON array `FEATHERBASE_APP_PATHS` in your untracked `.env.local`, restart
the server, then choose Tickets in app administration (or run
`featherbase advanced apps install-app tickets`). Either takes effect at once,
with no second restart; if the app cannot run, the Apps screen and every
Tickets request say why. Ordinary startup does not install it or create
sample requests.

An instance adds its own ticket types without a release: a System Manager
adds a row to Tickets' *Ticket type* Table (its states, one per line, the
first being where a ticket starts; its done states; the state a reopened
ticket returns to; optional routing) and one *Ticket type field* row per
field (text, long text, choice, date, person or link). A link field reads an
instance Table only when that Table is listed in the `linked_tables` setting,
and always with the requester's own permissions.

Requesters share public ticket summaries and progress. Original request details
stay with the submitter and support; employee verification and investigation
evidence remain support-only. Give staff the `Tickets Support` role and configure
the app's settings with person IDs, not display names: `support_users`,
`verification_admins` and `fulfillment_admins` are JSON arrays; `approval_routes`
maps regions to arrays of alternative approvers; `restricted_resources` is a
JSON array of restricted resource names. `assignees` is a JSON array of people
support may assign tickets to without giving them support rights; the assign
picker also offers everyone in the other lists. Assigning a ticket to someone
else emails them, once the save commits; creating a ticket never sends mail.
Missing authority or routing blocks
access decisions. Use the existing App Setting/instance-settings interface.

Tickets uses ordinary platform Table permissions: Administrator and System
Manager retain privileged read access. The `Tickets Support` role grants private
reads independently of action membership; removing someone from an action
setting alone does not revoke that role's read access. A private ticket's
assignee and the person it is raised for read its request through a read-only
share of that one row, which Tickets resets whenever either changes.

For an explicitly disposable, local development instance only:

```bash
node tools/seed-tickets-development.mjs --url=http://127.0.0.1:8000
```

This opt-in walkthrough creates fictional people and requests through the real
server. It refuses remote destinations, non-development databases and queues
containing real requests. It never connects to StyleHR, email, MotherDuck or
GitHub. Stage one records manual verification, decisions, fulfillment and
investigation; live integrations are a separate stage.

### Boot and smoke-test for contributors

`./init.sh` installs checkout dependencies, bootstraps local Postgres where
supported, migrates the platform and smoke-tests the running stack. It does not
prepare or install apps. In an Amp orb it starts the stack under the orb service
supervisor so it survives pause/resume. Use the printed portal for browser access.
Outside an orb it retains the local background-server boot path.

Tests that install apps must prepare fixtures explicitly:

```bash
pnpm apps:prepare
pnpm test
```

Tests use databases of their own, which the run makes and drops, not development data.
See [TESTING.md](TESTING.md) for the individual suites and spec scenarios.

### Connect an agent

An agent (Claude Code, Codex, any MCP client) reaches Featherbase at `/mcp` on the
API's address, with one of your access tokens. It acts as you: it reads and changes
only what you may, and history marks each change it makes with the token's label.
Issue a token under your account's access tokens (or `POST /api/access_tokens` with
`{ "label": "Claude on my laptop" }`), then:

```bash
# Claude Code
claude mcp add --transport http featherbase http://localhost:8000/mcp \
  --header "Authorization: Bearer fbt_…"
```

```toml
# Codex: ~/.codex/config.toml
[mcp_servers.featherbase]
url = "http://localhost:8000/mcp"
bearer_token_env_var = "FEATHERBASE_TOKEN"   # export FEATHERBASE_TOKEN=fbt_…
```

Use your instance's `API_PORT` (or its public address) in place of `8000`. The
tools:

- the site itself: `about_this_site` (which version of Featherbase it runs, and since
  when);
- rows: `list_tables`, `describe_table`, `query_rows`, `get_row`, `create_row`,
  `update_row`, `delete_row`;
- a Table's structure, if you may build Tables (System Manager): `create_table`,
  `add_column`, `change_column`, `rename_column`, `remove_column`;
- importing a file: `suggest_table` (a Table for a new file), `check_import`,
  `run_import`, `list_imports`, `undo_import`;
- pages: `page_guide`, `list_pages`, `get_page`, `save_page`, `edit_page`,
  `publish_page`;
- an app's own actions and reads: `list_app_actions` (what each app you can use
  lets you do, and what each action takes), `run_app_action`, `run_app_read`;
- a row's and a Table's actions: `list_table_actions`, `run_table_action`
  (retire a row with a reason and bring it back, submit, rename, change many
  rows at once);
- what surrounds a row: `get_row_context` (what you may do with it, its history,
  comments, who it is assigned to, tags, files and shares), `find_people`,
  `comment_on_row`, `assign_row`, `tag_row`, `follow_row`, `share_row`.

An app's records often change only through the app's own actions: a plain
`update_row` is then refused and names the app, and `run_app_action` does what
the app's screen does, under the app's rules. Each call carries an
`idempotency_key` your agent chooses, so a call sent twice is done once. An app
says what each action does and takes in its `featherbase.json`, under the
action: `description`, `input` (each payload field, with a line on what goes
there) and, for an action that removes something, `"destructive": true`. An
action that says nothing is still listed, by name.

What an agent is not offered, and why, is one list:
`apps/server/src/mcp-reach.ts`. It names every route of the API with the tool
that reaches it or the reason it stays with you at the screen (signing in,
access tokens, acting as someone else, installing apps, your own
preferences, uploading a file). Adding a route without a line there fails
`apps/server/test/mcp-reach.test.ts`.

An import takes the file as CSV text (at most 10,000 rows and 3 MB; save a
workbook as CSV first). `run_import` runs only with the `check` that
`check_import` returned for the same file, options and Table, and keeps the
import wizard's guards: a file whose every row is already there needs
`add_anyway`, and more than 20 changed rows need `confirm_changes`. Your agent's
app asks you before a tool that changes or removes what is there.
