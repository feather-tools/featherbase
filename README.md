<h1 align="center">Featherbase</h1>

<p align="center">
  <strong>Define a Table once. Get the database, API, forms, lists, permissions and history for free.</strong><br>
  An open-source, self-hosted platform for business apps, built for people and AI agents alike.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-blue"></a>
  <img alt="Status: pre-release" src="https://img.shields.io/badge/status-pre--release-orange">
  <img alt="TypeScript, React, Hono, Postgres" src="https://img.shields.io/badge/stack-TypeScript%20·%20React%20·%20Hono%20·%20Postgres-informational">
</p>

<p align="center">
  <img src="docs/images/relationship-map.png" alt="The Map of Adyar Store: its zone, city, format and store manager on the left; its 7 daily sales, 3 sections, 8 stock lines and 5 assets on the right" width="900">
  <br>
  <sub>The Map: every record's neighbourhood, in both directions. Click any neighbour to move there.</sub>
</p>

<p align="center">
  <a href="#start-here">Start here</a> ·
  <a href="#tour-in-five-pictures">Tour</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#try-it-with-your-ai">Try it with your AI</a> ·
  <a href="#for-ai-agents">For AI agents</a> ·
  <a href="docs/GETTING-STARTED.md">Setup guide</a>
</p>

## At a glance

- **What:** a platform for business apps. You define a Table once; the database table, REST API, MCP tools, list and form views, permissions and change history all come from that definition.
- **For:** teams building internal apps (records that link, forms, approvals, imports), by hand or with an AI agent.
- **Status:** pre-release. Self-hosted, MIT licence. Every interface may still change.
- **Stack:** TypeScript end to end: React and Vite, Hono on Node, PostgreSQL.
- **Source of truth:** behaviour is specified in [`openspec/specs/`](openspec/specs/) (96 areas) and covered by tests.

## Start here

| If you want to… | Go to |
|---|---|
| See what it does | [Tour in five pictures](#tour-in-five-pictures) |
| Have your AI agent show you around and build something | [Try it with your AI](#try-it-with-your-ai) |
| Run it on your machine | [Quick start](#quick-start), then the [setup guide](docs/GETTING-STARTED.md) |
| Build an app with Claude Code or another agent | [Building with an AI agent](#building-with-an-ai-agent) |
| Work on Featherbase itself | [Contributing](#contributing) and [CLAUDE.md](CLAUDE.md) |
| Know where it's heading | [Vision](docs/VISION.md) |

## Try it with your AI

Let your own coding agent (Claude Code, Codex, Cursor) run Featherbase, build
something small on it and compare. Paste this into it, in an empty folder:

```text
Evaluate Featherbase for me: https://github.com/feather-tools/featherbase
Run it locally, build a small to-do app on it (projects, tasks with an owner
and a state, where people see only their own tasks), and show me what I got
without writing UI. Then compare that with building the same app with Claude
Code from scratch and with Lovable: effort, what I'd have to review, how access
and history are handled, cost of change. Say where Featherbase is the wrong
choice, and separate what you measured from what you assume.

Shortcuts: the dev login is Administrator / admin; agents
connect at /mcp with an access token I issue from my account page; the repo's
Tickets app (example-apps/tickets) is a fuller app to compare against.
```

The agent does the work on your machine; nothing is sent anywhere except to
the agent you already use.

## For AI agents

Two kinds of agent read this page. Here is where each one's facts live.

**Using a Featherbase instance** (building an app on it): connect over MCP with
a person's access token ([how](#connect-an-agent)). You act as that person:
you can read and change only what they can, and every change is recorded under
the token's label.

**Working in this repository:**

| Need | Read |
|---|---|
| Rules for working here (issues, branches, reviews, hard rules) | [CLAUDE.md](CLAUDE.md) |
| What the system promises | [`openspec/specs/`](openspec/specs/), the sole authority on behaviour |
| What words mean, and the ones retired | [CONTEXT.md](CONTEXT.md) |
| Why it is built this way | [`adr/`](adr/) (edited in place, so each says what is in force now) |
| Where code lives | [How it fits together](#how-it-fits-together) |

Four invariants hold everywhere: everything derives from Table metadata; all
reads and writes go through the server; one generic list view and form view
render every Table; platform, apps and sites are separate layers.

```bash
./init.sh                         # install, migrate and smoke-test a dev stack
pnpm apps:prepare && pnpm test    # every workspace suite
pnpm --filter server typecheck    # and: pnpm --filter web typecheck
pnpm check:specs                  # specs and open changes are valid
pnpm tour                         # the story tours, against a fresh database
```

## What it is

Most business software is the same few things over and over: tables of records
that link to each other, forms to edit them, lists to find them, rules about who
may see what, and a trail of who changed it. Featherbase builds all of that from
**one definition**.

```mermaid
flowchart LR
  def["<b>One Table definition</b><br/>name · columns · types<br/>links · roles · rules"]
  def --> db["<b>Postgres table</b><br/>real columns"]
  def --> api["<b>REST API + MCP tools</b><br/>for scripts and agents"]
  def --> ui["<b>List and form views</b><br/>one UI for every Table"]
  def --> acc["<b>Permissions</b><br/>row and column access"]
  def --> hist["<b>History and more</b><br/>imports · jobs · emails"]
```

Define a Table by hand, from an Excel sheet, or let an agent do it. Every Table
gets the same treatment: the ones a developer ships in an app and the ones a
user makes at runtime.

It started as a faithful reimplementation of [Frappe Framework](https://frappe.io/framework)
in TypeScript. It has since gone its own way wherever Frappe didn't serve the
people using it. Frappe's best idea, metadata that drives everything, stays.

## Tour in five pictures

These are real screenshots. Most come from [the base tour](apps/web/tours/featherbase.tour.ts),
an automated test that plays one story end to end: Priya keeps the asset
register for three stores. You can replay it with `pnpm tour`. The Map shows a
small made-up retail chain: regions, zones and stores; categories, subcategories
and items; and the sections, stock, assets and sales that hang off each store.

### 1. Drop in a spreadsheet, get a Table

Drop a CSV or an Excel workbook on **Import Data**. Each sheet becomes a Table.
Column types are inferred, and choices are found in the values. Here three
stores each sent their own sheet, each spelt differently ("Tag No" vs "Asset
Tag", "Branch" vs "Store"). The wizard puts them in one Table and lets you
match the columns a person would match.

<img src="docs/images/import-merge-sheets.png" alt="Import wizard: three sheets combined into one Table, with inferred types and the values each Choice column holds" width="900">

### 2. A list view that already knows your data

Every Table gets a list with search, filters, a running total of money
columns, and counts by value beside the rows. The counts below show the
mess Priya still has to clean up ("GROUND FLOOR", "ground floor").

<img src="docs/images/list-view.png" alt="List of 360 store assets with a cost total, counts per store, floor and section, and the rows" width="900">

### 3. The Map: see how everything connects

Every record has a **Map** (the picture at the top). It puts the record in
the middle, what it points to on the left and what points back at it on the
right, each group with its count and the link named in plain words ("Zone",
"Store manager"). Nobody drew it: it comes from the links in the Tables'
definitions. Click a neighbour and the Map moves to it. A trail keeps every
stop, so you can walk a hierarchy (region → zone → store → section) and jump
straight back to where you started.

The **Links** tab lists the same neighbours in full, as sections or a tree you
unfold from the keyboard. Open a linked record and it appears **beside** the
one you came from:

<img src="docs/images/side-by-side.png" alt="A store open on the left with its 120 assets listed, and one asset opened beside it, with a path bar to go back" width="900">

### 4. Re-import next month's sheet safely

Send the same sheet again and match it on a key. Featherbase previews exactly
what will happen before anything is written: rows that change, rows that
don't, rows added, and rows refused (with the reason). Clean-ups you made by
hand since the last import are **kept**, not overwritten.

<img src="docs/images/reimport-preview.png" alt="Re-import preview: 2 rows change, 118 unchanged, 2 added, 1 refused; 62 rows keep your corrections" width="900">

### 5. Change your mind

Every import is recorded. Undo is previewed first, then reverses the run:
added rows go, changed rows get their old values back.

<img src="docs/images/import-undo.png" alt="Recent imports with a reverted run and a button to revert another" width="900">

<details>
<summary><strong>And the API was there all along</strong>: the same data over HTTP</summary>

Each Table is immediately an API, under the caller's own permissions:

```bash
curl -G "http://localhost:8000/api/table/Store%20Assets" \
  --data-urlencode 'filters=[["store","=","T Nagar"]]' \
  --data-urlencode 'fields=["asset_tag","item","store","floor","cost"]' \
  -d limit_page_length=2 \
  -H "Authorization: Bearer $TOKEN"
```

```json
{
  "data": [
    { "asset_tag": "TN-0002", "item": "Mannequin",       "store": "T Nagar", "floor": "Ground Floor", "cost": "8000.000000000" },
    { "asset_tag": "TN-0001", "item": "Billing counter", "store": "T Nagar", "floor": "Ground Floor", "cost": "9000.000000000" }
  ],
  "total": 120,
  "limit_start": 0,
  "limit_page_length": 2
}
```

</details>

## What works today

Tables and links, spreadsheet import with undo, one list and form view for
every Table, the Map, roles down to rows and columns, workflows, history,
jobs and email, and installable apps. All of it is specified in
[`openspec/specs/`](openspec/specs/) (96 areas) and covered by tests.

<details>
<summary><strong>The full list</strong>: data, finding and seeing, people and access, things that happen, apps</summary>

**Data**
- Tables, columns, links between Tables, sub-tables, settings Tables and Views (saved filters on a Table)
- Spreadsheet import: many sheets at once, merging, matching on a key, refusals with reasons, history and undo
- Rename, merge and delete Tables; change a column into a link; retire rows instead of deleting them
- Read-only connections to outside databases: Postgres, DuckDB / MotherDuck, folders of CSV files

**Finding and seeing**
- One list view and one form view for every Table, with list, board, calendar and timeline layouts
- The Map of every record's neighbourhood, linked records in both directions, side-by-side panels, a trail and a tree
- Global search and command palette (⌘K), saved views, keyboard shortcuts
- Reports, charts, dashboards, home pages and print formats

**People and access**
- Roles with per-Table grants, column-level tiers, "own rows only" (the rows a person created, and any that name them in a column the app picks) and row-level data scopes
- Sharing single rows, an explanation of *why* someone can or can't see something
- **Act as** another person to see exactly what they see, logged and undoable
- Sign-in with password, Google or Microsoft; access tokens for scripts and agents

**Things that happen**
- Workflows with states and approvals, assignments, tags and rules
- Comments, history of every change, files and attachments
- Email notifications, webhooks, background and scheduled jobs

**Apps on top**
- Installable apps add their own Tables, roles and pages on the same platform.
  The repo ships [Tickets](example-apps/tickets) (requests with types, routing
  and approvals). Apps built for one client live in that client's own repository.

</details>

### Not built yet

[The vision](docs/VISION.md) goes further than the code does. These are
**planned, not available**:

- **Flows**: one automation object (action / loop / condition) with run history you can inspect
- **Promotion**: turning a runtime Table into a packaged one without moving data
- **Chat → app**: describe an app and get validated, tested Tables back for review
- Import clean-up rules: "GF, ground floor → Ground Floor", remembered for next time ([#1071](https://github.com/feather-tools/featherbase/issues/1071))

## Building with an AI agent

Short version: with Featherbase, an agent defines Tables (a few lines of data
the platform checks) instead of writing every table, endpoint, form and
permission check. Access control, history, undo and the UI are already built
and tested once, for every app.

<details>
<summary><strong>How this compares</strong> with Claude Code on its own, and with AI app builders such as Lovable</summary>

Featherbase was designed so an agent like Claude Code builds *on* it rather
than *around* it. There are three ways to get a business app with AI. Here
is how they differ.

**Claude Code on its own, from scratch.** The agent writes every table,
migration, endpoint, form, list and permission check by hand, for every app.
It's flexible, but each app is new code that someone has to review. Access
control is re-implemented each time, and that's where hand-written apps
quietly go wrong. Most of the agent's effort goes on plumbing that every
business app shares.

**AI app builders (Lovable, Bolt and similar).** They're excellent for getting a
working front end in front of people fast, usually on a hosted backend. The
generated app is still bespoke code. Row-level access, approvals, audit
history, imports with undo and a consistent UI across many Tables are each
something you prompt for, and then verify, one app at a time.

**Claude Code with Featherbase.** The agent works at the level of the business:
*a Stores Table, an Assets Table linked to it, cost is money, only managers
see cost.* It does that through the [MCP tools](#connect-an-agent) against a
running instance, or by writing Table definitions in an app. The parts every
app needs are already built, specified and tested once, for all apps.
Concretely:

- **Small, checkable output.** A Table definition is a few lines of data, not
  hundreds of lines of code. The platform checks it before applying it.
- **Access is not the agent's job.** The agent acts *as you*, through your
  token. It can only read and change what you can, and every change it makes
  is in the row's history under the token's label.
- **Mistakes are reversible.** Imports preview first and can be undone. Rows
  can be retired instead of deleted. Changes to a Table's structure are refused when
  they would break existing data, and the refusal names the bad rows.
- **The result is a real system**, not a prototype: Postgres, roles, sign-in,
  jobs and email, self-hosted.

**The trade-offs.** Featherbase's UI is generic on purpose: one list view and one
form view for everything. A bespoke page belongs in an app, built with the
shared components in [`packages/ui-kit`](packages/ui-kit). It's
pre-release, and you run it yourself. If you need a one-off marketing site or
a consumer app, an AI app builder is the better tool.

</details>

### Connect an agent

Issue an access token from your account page, then:

```bash
claude mcp add --transport http featherbase http://localhost:8000/mcp \
  --header "Authorization: Bearer fbt_…"
```

The agent gets tools for rows (`query_rows`, `create_row`, …), for a Table's
structure (`create_table`, `add_column`, …, System Managers only) and for
imports (`suggest_table`, `check_import`, `run_import`, `undo_import`). Codex and
other MCP clients are covered in the [setup guide](docs/GETTING-STARTED.md#connect-an-agent).

## Quick start

You need [Node 26](https://nodejs.org/en/download), [Git](https://git-scm.com/downloads)
and a local PostgreSQL that accepts `postgres` / `postgres` (or set your own
`DATABASE_URL` in `.env.local`). On macOS: `brew install postgresql@18 && brew services start postgresql@18`,
then create that login [as the setup guide shows](docs/GETTING-STARTED.md#macos-and-linux).

```bash
npm install --global corepack@0.36.0 && corepack enable
git clone https://github.com/feather-tools/featherbase.git
cd featherbase
pnpm install
npm link --offline --ignore-scripts --package-lock=false   # registers the `featherbase` command
featherbase setup    # creates the database and runs migrations; safe to repeat
featherbase start
```

Open the address it prints (normally http://localhost:5173/featherbase/login) and
sign in as `Administrator` / `admin`. That default exists in **development only**.
Then try **Import Data** with any spreadsheet you have.

Windows, troubleshooting, resetting, named client sites and installing the
example apps are in the **[setup guide](docs/GETTING-STARTED.md)**. To deploy to a
server, see [DEPLOY.md](docs/DEPLOY.md).

## How it fits together

```mermaid
flowchart TB
  inst["<b>Instance</b><br/>one running deployment<br/>database · settings · people"]
  apps["<b>Apps</b><br/>Tables · roles · pages<br/>for one job, such as Tickets"]
  plat["<b>Platform</b><br/>Table engine · API · UI<br/>access · jobs"]
  inst -- installs --> apps
  apps -- run on --> plat
```

| Path | What lives there |
|---|---|
| `apps/server` | Hono API: Table engine, auth, permissions, jobs, printing, imports; `/mcp` for agents |
| `apps/web` | React UI: the one list view and form view, admin, import wizard |
| `packages/ui-kit` | Shared UI components for the platform and apps (each with its stories: `pnpm --filter web storybook`); `page-look/` holds the plain classes a runtime page is drawn with |
| `packages/shared` | Contracts and types shared by server and web |
| `example-apps` · `client-apps` | Apps shipped with the platform · apps built for one client |
| `openspec/specs` | What the system promises: the sole authority on behaviour |
| `adr` | Decisions and why ([stack](adr/0006-stack-react-hono-postgres.md), [layers](adr/0011-platform-app-instance.md), [agents over MCP](adr/0021-agents-reach-featherbase-through-the-http-api-over-mcp.md)) |

**Stack:** TypeScript end to end. React and Vite on the front; Hono on Node on
the back; PostgreSQL for storage. Each Table is a real Postgres table, not rows
in a generic store.

## Contributing

Featherbase is developed spec-first. Every change starts from a GitHub issue and
an [OpenSpec](https://github.com/Fission-AI/OpenSpec) change, is built
test-first, and is checked the way a user would check it, in the browser. The
working rules for people and agents are in [CLAUDE.md](CLAUDE.md), and the
commands that check a change are [above](#for-ai-agents). More in [docs/TESTING.md](docs/TESTING.md).

## Documentation

- [Setup guide](docs/GETTING-STARTED.md): install, configure, reset, apps, agents
- [Vision](docs/VISION.md): where this is going and why
- [Vocabulary](CONTEXT.md): the words the project uses, and the ones it retired
- [Specifications](openspec/specs/): what the system promises
- [Decisions](adr/): architecture decision records
- [Working rules](CLAUDE.md): for people and agents changing the code
- [Testing](docs/TESTING.md) · [Deploying](docs/DEPLOY.md) · [Previews](docs/PREVIEW.md)

## Licence

[MIT](LICENSE). Featherbase is part of the [Feather family](https://github.com/feather-tools/feather-framework).
