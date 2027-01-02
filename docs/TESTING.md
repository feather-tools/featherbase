# Testing

**This is what we have as of now, not a fixed standard.** Each rule below comes with its reason, so that you can see when
the reason doesn't hold. When a real need conflicts with a rule, or you see a better way, do the most sensible thing and
offer it to whoever you work for, or at least write it on the PR: what this said, what you did, and why. Then change this
page.

## Who decides this?

List what the change promises. For each promise ask **who decides this?**, and test it there and nowhere else.

| Who decides | Kind of test | Where |
|---|---|---|
| **The server:** who may, what is stored, what is refused | **API test** (server integration): a request, the real app and a real database, no screen | `apps/server/test/**/*.test.ts` |
| **The screen:** typing, the keyboard, what a refusal looks like, what is sent and when | **Screen test** (web component): screen to API to database, in a simulated browser (jsdom) | `apps/web/test/**/*.test.tsx` |
| **A calculation** with many odd inputs, and nothing else running | **Unit test** | `packages/shared/test` |
| **Nobody alone:** it works only when all of it fits together | **User journey:** a [tour](#tours), in a real browser | `apps/web/tours/*.tour.ts` |

- **One home for each promise** (MECE: none tested twice, none left out). A promise tested in three places is three
  tests to change when it changes, and nobody knows which one is meant to catch it. So the screen's test never checks the
  server's rule again; it checks that the screen shows what the server said. Within a file, group by one question only,
  such as what the person is doing.
- **There is no right number of tests.** A number becomes a target and gets filled.
- **Permissions are API tests,** as one list of cases (may read, shared with, only their own rows, no right). The
  answer depends on roles, shares and rows in the database, and a unit test would have to fake all of that. A rule that is
  a pure calculation is a unit test.
- **A user journey is one feature, told as one person's ordinary day:** create, read, update and delete, on more than one
  record, coming back at least once. Fast tests can't see a page that is laid out wrong, an app's own page file, or one
  step handing over to the next. A second journey, or a failure in one, is for what would break someone's trust and takes
  the whole system to show, such as *"the payment failed: was I charged?"*
- **Any other browser test** (`apps/web/e2e`, Playwright) is for what only a browser can show: a rendered stylesheet, real
  layout, a file dropped, the URL bar. Agents once wrote more and more of these, and everyone waited for them (#1080).
- **See it fail for its own reason.** Before the feature exists every test fails, which proves little. Take away the one
  rule a test is about and see whether it notices. Two traps met here: two Tables' rows need the same id before "not from
  another Table" proves anything, and a check that passes the moment something shows can miss what goes wrong just after.

[The tests of tags](../apps/web/test/tags.test.tsx) are the example to copy, with their
[API tests](../apps/server/test/tags.test.ts) and their [tour](../apps/web/tours/tags.tour.ts).

### Where the data comes from

Each test makes its own, through the server, the way the product would: the Table, the rows, the people with their
roles. So the whole story is in one place, and no test depends on another's leftovers. There are no fixture files. API and
screen tests run in [a transaction that is rolled back](#the-sandbox-model); browser tests commit, so they run on a
database of their own.

### The Session's words

A test that drives a screen is written in the words of
[feather-testing-core](https://github.com/feather-tools/feather-testing-core), so that a person can read it:

```ts
await onScreen().clickButton('Tag').fillIn('Find or add a tag', 'urgent').pressKey('Enter').assertText('urgent')
```

Most of the words are the same in a screen test and a browser, so a test can move between them. In a screen test the Session
is `renderSession(path, client)` for a page of the Admin, or `onScreen()` for a part the test mounts itself (both from
`apps/web/test/pg-test.ts`); in a tour, `s.session`. For what has no word, use a named `.step('why', …)`, not raw calls
around the chain: the name is what a failure prints. The same step needed twice is a word missing from the library:
add it there.

### A pretend server

Screen tests use the real server, in-process. A pretend one only does what we believe the real one does, and still passes
when the real one changes. It is right when the answer must be **late, or fail, at one exact moment**, which the real one
can't be made to do. Keep those in a group of their own that says so.

### The notices

`pnpm test:notices` says what stands out in the tests a change adds: a browser test outside the tours, a pretend server,
raw calls with no Session, and with `--times` (which runs the changed tests) any that takes over 5 seconds. **It asks; it
never refuses**, because an agent stopped with no honest way on finds a dishonest one. Change the test, or keep it and write
the reason in the file:

```ts
// why pretend server: the list must come after the second tag is typed
```

The kinds are `browser`, `pretend server`, `raw` and `slow`. Claude Code runs it by itself (`.claude/settings.json`) after a
test file is written, and before `gh pr ready` and `gh pr merge`; its output, with the reasons given, is markdown for
the PR, where a reviewer judges them. When most of the reasons for a kind are good ones, the notice is wrong: change it
or drop it. `pnpm test:notices --promises <file>` reads a table (promise | who decides it | test) and says which named
tests are not there.

## Running tests

```bash
pnpm test                                        # every workspace's suite
pnpm --filter server test                        # server suite
pnpm --filter server test test/naming.test.ts    # one file (anything after is a vitest filter)
pnpm --filter web test                           # web component suite
pnpm --filter web test:stories                   # every Storybook story, in a headless browser; no database
                                                 # (a story tagged `touch` runs with a finger for a pointer)
pnpm --filter web e2e                            # Playwright e2e, on its own isolated stack
pnpm tour                                        # the tours; add a file name for one
pnpm test:notices                                # what stands out in the tests of this change
pnpm smoke                                       # server + web smoke (web half needs ./init.sh running)
pnpm test:coverage                               # every suite with coverage and its floor
pnpm --filter server typecheck
pnpm --filter web typecheck
pnpm check:e2e-dsl                               # e2e specs use the DSL fixtures
```

Run `pnpm apps:prepare` after installing dependencies and before the server
and web suites: it builds the apps the suites install
(`example-apps/tickets`, `test-apps/scope-proof` and the other test apps;
the apps have their own npm lockfiles and are not pnpm workspace members). CI
and `./init.sh` do this for you. It installs and builds; it does not run the
apps' tests. Those are each app's `npm test`, and CI's.

`typecheck` runs `tsc` twice — on `src`, then on `tsconfig.test.json`, which
adds the test directories (and for web `e2e/` and the Vite/Playwright
configs). A type error in a test fails typecheck like one in `src`.

`pnpm --filter web e2e` sets `E2E_ISOLATED=1`: Playwright resets and migrates
its own database (`<DATABASE_URL's name>_e2e`) and starts its own API and web
servers on ports 8020/5193 (`E2E_API_PORT`/`E2E_WEB_PORT` move them), then
tears them down. `pnpm smoke` does not; it drives whatever is already up on
`:5173`, which is why `./init.sh` runs it as its boot check.

**CI** (`.github/workflows/test.yml`) has two shapes (#1596, #1599):

- **The merge path**, run once per change by the merge queue, by a manual run,
  or on a PR labelled `run-ci`: both typechecks, the app-version check, the
  server and web component suites, the committed-write proofs, the client apps'
  tests, every Storybook story, the smoke test and the tours. No coverage. The suites run in lanes packed by each
  file's last measured time (`tools/ci-lanes.mjs`, `tools/ci-timings.json`),
  three lanes per runner, each on a database of its own. A file missing from
  the timings counts as the median; refresh the file when lanes drift apart.
- **Nightly**: everything, coverage and its thresholds included, plus the
  validations and guards (`pnpm check:*`), served and the quick start.
  A red nightly opens or updates the issue "Nightly CI is red". Run it by hand
  with **Run workflow → nightly**.

A PR push without `run-ci` runs nothing real: `unit` and `e2e` pass through so
the PR can enter the queue. Run the guards you touched locally before queueing
(`pnpm check:specs`, `pnpm check:scenarios`, and so on); nightly catches the
rest. `unit` and `e2e` report on every PR, so never add a workflow-level
`paths` filter to `test.yml`. The app-version check fails a change that sets
an app's `version` to one not greater than `main`'s (`pnpm check:app-versions`).

Nightly, for coverage, the server suite runs in three shards and the component suite in four, each with a runner and a
PostgreSQL of its own. Files run one after another within a shard: coverage was measured that way, and a runner has few cores.
`coverage-server` and `unit-web` merge the shards and enforce the floors; `coverage-merged` adds the browser runs. The
required `unit` and `e2e` checks are light verdicts over the jobs that were wanted: a skipped job passes only when the run
did not want it.

## The sandbox model

By default, each test body runs inside one Postgres transaction that is **rolled back**
when it ends, so whatever it created — Tables, rows, users — vanishes, with no
teardown and no cross-test pollution. The test drives the real app in-process,
so the full path (routes → auth → permissions → lifecycle → SQL) runs.

Requests sharing that rollback connection run sequentially. Tests that deliberately
hold one request while another completes must use `committedTest` from the same
binding instead: their requests use independent committed transaction roots.
They must release and drain held requests before teardown. The fixture snapshots
and restores baseline tables, rows, sequences and added schemas/columns on a
database stamped `test`; it requires the privileged test role. It does not restore
arbitrary changes to existing column types or functions. A killed process can
bypass restoration, so use a fresh disposable database after interrupted runs.

`apps/server/test/pg-test-shared.ts` is the one place that binds the harness
to this app: it routes the app's queries through the test's transaction
(`_setSqlDelegate` in `src/db.ts`), provides pre-authenticated fixtures such as
`admin`, and on teardown clears the metadata cache, Data Source registry and
rate limiter. The server suite imports from `apps/server/test/pg-test.ts`; the
web suite's `apps/web/test/pg-test.ts` reuses the same binding, never a copy.

```ts
import { describe, expect } from 'vitest'
import { test } from './pg-test'          // NOT vitest's test — the sandboxed one
import { makeTable } from './fixtures'

describe('naming', () => {
  test('series names are sequential', async ({ admin }) => {
    await makeTable(admin, { name: 'Nm Invoice', id_pattern: 'NMINV-.####', columns: ['title'] })
    const row = await admin.post<{ row_id: string }>('/api/save_row', {
      table: 'Nm Invoice',
      row: { title: 'first' },
    })
    expect(row.row_id).toBe('NMINV-0001')
  })
})
```

`admin` is a `TestClient` signed in as Administrator. You can also query `sql`
from `../src/db` mid-test and see the test's own uncommitted state. The
sandbox still sees committed data, so pick names that don't collide with seeded
ones.

Reach for `apps/server/test/fixtures.ts` before writing a per-file setup:
`makeTable` (column shorthand like `'qty:Int'`), `grantRole` (idempotent Role →
Permission), `createUserWithRole`, and `expectApiError` for asserting an error
envelope whether the call threw or returned a non-ok `Response`.

`atMostQueries(n, call)` fails a call that asks the database more than `n` times, and lists what it asked.
`apps/server/test/query-caps.test.ts` holds a list, a row, a save and the people list to what they ask today, with a few rows,
so a read that starts to ask once per row fails there. Lower a number when it goes down; before raising one, read the list.

**A component test must not end with a request in flight.** Writes fired as
`void api.post(...)` (theme, language, list settings) would otherwise run after
rollback and commit for real, breaking a later test. Wait for the round trip —
poll the server until it reports the new value. `apps/web/test/theme.test.tsx`
carries the helper.

### A database for each worker

Vitest runs several test files side by side, each in a worker, and **every worker has a Postgres database of its own**
(#1981). Files on one database can't run together: `drainJobs()` drains every queued job, so they take each other's, and
they wait for each other's row locks on numbering. There is nothing to set up; `apps/server/test/worker-databases.ts` does
it for the server and the web suite:

| Database | What it is |
|---|---|
| `featherbase_test_<checkout>_template` | Migrated once and kept. Built again when a file in `migrations/` changes. |
| `featherbase_test_<checkout>_<run>_w<n>` | Worker n's copy of the template, dropped when the run ends. |
| `…_w<n>_ext` | That worker's outside database, for the Data Source tests. |

- **Two runs never meet**, in two checkouts or in one: the names come from the folder and the run's process. What a killed
  run left is dropped by the next run in that checkout, and a deleted checkout's template by the next run in any.
- **`DATABASE_URL` only says which Postgres** to make them on, so a run without one can't reach another checkout's tables.
  It writes nothing to the database named, and refuses to start when that one is stamped as another environment's. The login must be allowed to create databases and to connect
  to the one named `postgres`.
- **How many:** half the cores, at most 6 (`tools/test-workers.mjs`); `pnpm --filter server test --maxWorkers=1` runs one
  file at a time.
- **Connections:** they all share one Postgres, which allows 100 unless told otherwise. A worker's server opens at most 16
  (`DATABASE_POOL_SIZE=8`, and as many again that only hold locks) and mostly holds two to five. The two files about a
  server's own twenty connections import `./server-pool-size` and take turns, in every run on that Postgres.
- **Two full runs at once** need as much again, and so does anything else on that Postgres (each open dev server holds a
  few). Give them `--maxWorkers=3` each, or raise `max_connections` in `postgresql.conf` to 200 and restart Postgres.
  Short of connections, tests fail with "too many clients" or a time limit, in files that pass alone.
- **A file runs after others on the same database, and which ones changes from run to run.** Each file finds the job
  queue, the request log, the visit trail and the settings locks empty; anything else a file commits it must clean up.
- **The server is still shared.** A role belongs to the whole Postgres, so name one you create at random; a question to
  `pg_locks` or `pg_stat_activity` names `current_database()`. So are the checkout's folders: write to a folder from
  `mkdtemp`, remove only the one you made, and listen on port 0. Uploads go to a folder of the worker's own
  (`FILE_STORAGE_DIR`).

Two kinds of run stay on the one database `DATABASE_URL` names, one file at a time: the opt-in committed-write proofs
below, and an app's own platform tests (`packages/app-test-kit`). `apps/server/test/global-setup.ts` migrates it and empties
`background_job`, where a killed run leaves `queued` rows that the next `drainJobs()` would count. Playwright has
`workers: 1`, because every spec drives one running server.

### Tests that commit for real

Every non-sandboxed test file says why in its header comment.

- `apps/server/test/rls.test.ts` checks native row-level security through a
  second connection under a login role it creates for the run, which could
  never see an uncommitted sandbox transaction, so it commits and drops the
  role after. The `DATABASE_URL` user must be allowed to create roles.
- `apps/server/test/workflow-active-commit.test.ts` proves two workflow
  activations contend, which needs independent committing connections. Create
  a disposable database `featherbase_<worker>_workflow_commit_e2e` on
  `127.0.0.1:5432` and run the opt-in command in the test's header; global
  setup migrates it and the proof checks its test-environment stamp before
  writing. It keeps its records for inspection, so never point the ordinary
  suite at that database.
- `apps/server/test/managed-settings-commit.test.ts` proves a workflow action
  and an assignment rule's stamp honour a locked set that an instance-settings
  apply commits while they wait (#493). Create a disposable database
  `featherbase_<worker>_settings_commit_e2e`, migrate it, and run the opt-in
  command in the test's header; CI's `commit-proofs` job runs it. It keeps its records.
- `apps/server/test/security-concurrency-commit.test.ts` proves concurrent
  workflow actions have one winner (#572), conditions are checked after a
  waiting edit commits, and comment/file/share saves serialize with parent
  rename/delete in either order (#599). Create the disposable local database
  `featherbase_security_concurrency_commit_e2e` and run the opt-in command in
  its header. Global setup migrates it; the tests check its environment stamp
  and keep their records. Never use a default development or test database.

## Spec scenarios

A fenced scenario in `openspec/**/spec.md` is proven by one Vitest test bound
to it (#1070): `scenarioFor(test, '<capability>')` from
`apps/server/test/scenario.ts`, then `scenario('<the scenario's name>', …)`.
The body walks the scenario's Gherkin in order. Each `step(...)` names the
next line, by its exact text or a pattern, and a step out of order, changed or
left out fails the test. Put it at the fastest layer that proves it:
`apps/server/test/scenarios/` for the server, `apps/web/test/scenarios/` for
what a person reads on screen.

```ts
const scenario = scenarioFor(test, 'naming-and-numbering')
describe('naming-and-numbering', () => {
  scenario('An imported row already holds the next number', async ({ admin }, step) => {
    await step('a table "Bin" whose rows are numbered 1, 2, 3', () => makeTable(admin, { … }))
    …
  })
})
```

A scenario on screen is one chain of [the Session's words](#the-sessions-words) inside each step. It sets up data with
the `seed(table, values)` and `createUser({ roles })` fixtures, and keeps the When as an explicit request. On the
server, check a refusal with `expectRefused(call, status, message?)` and a raw Response's status with
`expectStatus(res, status)` (`apps/server/test/fixtures.ts`).

```ts
await step('the user corrects the plant code', async () => {
  const { session } = await renderSession(rowHref('Plant', plant.row_id), admin)
  await session.fillIn('Plant Code', '8159').clickButton('Save').assertText('Saved')
})
```

`pnpm check:scenarios` (nightly in CI, so run it yourself) fails unless every fenced scenario
of the effective spec has exactly one bound test, and every binding names a
scenario the spec has. A scenario in prose needs none; one proven by a tour is written in prose and names the tour.
`pnpm scenarios:report` runs the bound tests and writes
`scenarios-report/index.html`. It lists every capability, requirement and
scenario with its Gherkin, the test that runs it and whether it passed, prose
scenarios included.

## Tours

A tour (`apps/web/tours/*.tour.ts`, #1070) tells one story in a real browser, as the person in it lives it. It catches
what narrow tests miss: one feature handing over to the next, a normal user rather than Administrator, realistic amounts of
data, and steps that are too slow. They began after a basic feature failed twice in a demo while every narrow test was
green.

- **The product tour** (`featherbase.tour.ts`): what must always work, from a spreadsheet to an app you can navigate. First
  the simple path with one clean sheet, then the stores' own messy sheets on top.
- **A user journey** (`tags.tour.ts`): a short tour of one feature, or of one app, in
  [the Session's words](#the-sessions-words), because this is the test people read.

How they run:

- **Through the screen only.** The setup is what is there before the day begins: the people who sign in (`ensurePerson`), and
  an installed app with the records others put in it (`ensureApp`). Everything the story is about is done the way a person
  does it, and later chapters use what earlier ones made.
- **The watchdog.** A tour fails on any uncaught page error, server error
  (5xx) or request that got no answer, even if every assertion passes. It also
  fails on any chapter slower than its time limit.
  `tours/harness.tour.ts` proves the watchdog itself still works.
- **Gaps.** A step the platform can't do yet is a `gap(...)` naming its issue.
  It shows as a card in the video and a note in the report, and never fails the
  tour.
- **One install per run.** `playwright.tours.config.ts` builds the web app,
  resets its own database (`<name>_tours_e2e`) and serves both from the API
  server, as an instance does.
- **Before every merge.** The `tours` job runs in the merge path, beside the others, whatever the change touches, and the
  required `e2e` check needs it. For eleven days in December 2026 it ran only at night, where a red run stops nobody.

```bash
pnpm tour                                   # every tour, as CI runs them
VIDEO=1 pnpm tour --grep "Featherbase:"     # slow, captioned: test-results/tours/**/video.webm
TOUR_URL=https://<preview> pnpm tour        # against a running instance, before a demo
TOUR_ROWS=500 pnpm tour                     # the base tour with bigger sheets
```

`VIDEO=1` shows each chapter as a title card and each step as a caption, so the
recording can serve as a product video. Playwright records it with its own
ffmpeg (`pnpm --filter web exec playwright install ffmpeg`). Each chapter's time
is printed and kept in the HTML report (`apps/web/tours-report/`).

## E2E specs

Every spec imports `test` or `anonymousTest` from `./fixtures`, and which one
*is* its auth story: `test` is already signed in as Administrator (a
`storageState` captured once per worker through the real login form);
`anonymousTest` starts signed out, for the login surface itself, another
identity, or a page reached with no session. They are few on purpose (#1080):
the smoke test, and what only a browser can show about layout or focus. Behaviour
is tested where it is decided, and journeys are tours.

Both fixtures are backed by the
[feather-testing-core](https://github.com/feather-tools/feather-testing-core)
DSL, pinned exactly in `apps/web/package.json`. A spec drives the browser
through its `{ session }`:

- `visit`, `clickButton`/`clickLink`, `fillIn`/`selectOption`/`check`/`choose`
  for controls with an accessible name or `<label>`;
- `assertText`/`refuteText`, and `assertHas`/`refuteHas(selector, { text, count })`
  for presence, counts and text under a CSS selector such as a testid;
- `assertPath`/`refutePath` for an **exact** path;
- `within(selector, s => …)` for `assertExactText`, `assertAttribute`,
  `assertComputedStyle` and horizontal overflow/scroll checks on one element;
  `reload()`.

Raw Playwright (`page`, `context`) goes only inside a named
`session.step('<what this does>', async ({ page }) => { … })` — for testid or
`[data-field]` addressing, file inputs, drag, keyboard and focus proofs,
`page.evaluate`, route stubs, downloads, or a URL regex. Name the step the way
you'd narrate it: the name is what a failure prints.

```ts
test('pages through the list', async ({ session }) => {
  await session
    .visit(`/admin/${encodeURIComponent(DT)}`)
    .assertHas('[data-testid="list-total"]', { text: '30 total' })
  await session.step('go to the second page', async ({ page }) => {
    await page.getByTestId('next-page').click()
  })
  await session.assertHas('[data-testid="page-info"]', { text: '21–30 of 30' })
})
```

Traps:

- `assertHas(…, { text })` is a **substring** match, even with `exact`. An
  exact `toHaveText('2')` must stay a raw `expect` inside a step — swapping it
  would let "12" pass.
- `assertPath` is exact. "Somewhere under /admin" is a step with
  `expect(page).toHaveURL(/…/)`.
- Real routes live under `/featherbase/…`; visit `/` and let it redirect.
- A second browser context gets its own `createSession(page)` from
  `feather-testing-core/playwright`.
- Waiting on realtime: `waitForRealtime(page, channel)` waits until the server
  has authorized the subscription, not a timer.
- If you drive your own stack instead of `E2E_ISOLATED=1`, boot it with the
  raised `PREAUTH_*_MAX` limits `playwright.config.ts` uses, or the login rate
  limit trips partway through, and reset the database between full runs.

**At least one journey per surface arrives by clicking** (#257): a URL proves
the destination, never the path to it. Keep deliberate deep-link tests and
say why in a comment; `page.goto` for incidental fixture navigation is fine.

`pnpm check:e2e-dsl` (`tools/check-e2e-dsl.mjs`, run in CI) fails any
`apps/web/e2e/*.spec.ts` that does not import `test` or `anonymousTest` from
`./fixtures`, or that imports `test` from `@playwright/test` or
`feather-testing-core/playwright`. A file whose first line is
`// e2e-dsl: exempt — <reason>` is skipped.

## Conventions

- **Names** are spec sentences. A spec-tier test leads with the rule ID it
  verifies and may carry the example table
  (`'UPS-R2 examples: one match updates · none inserts · …'`); other tests are
  verb-first with no "should" (`'series names are sequential'`).
- **Assert the shape.** `toBeTruthy()` / `toBeDefined()` are banned: use
  `toMatch` against an id pattern, `toEqual` against a structure, and
  `expectApiError` for an error envelope.
- Don't mock the database: the sandbox gives every test a real one. For the
  API, see [A pretend server](#a-pretend-server). Don't add cleanup to
  sandboxed tests: the rollback is the cleanup.

## Coverage gates (ADR 0012)

Coverage is per package, collected only by `pnpm test:coverage` (never by
plain `pnpm test`) and scoped to each package's `src/` — v8 for server and
shared, Istanbul for web. The standalone web number counts component tests;
the merged web report below also counts E2E. The server's `migrations/` are
excluded (a separate process applies them; shipped migrations are append-only
history). Hosted MotherDuck I/O is an explicit excluded boundary in
`motherduck-hosted.ts`; local token validation and query construction remain
measured. Thus even a 100% report does not claim to test the hosted service.

**The numbers live in code, nowhere else** (#1599): each package's
`vitest.config.ts` `coverage.thresholds`. Coverage is measured, and those
thresholds enforced, by the **nightly** run only; the merge path runs the
suites without coverage. The nightly server shards run with thresholds zeroed
and `coverage-server` enforces them on the merged shard reports; locally each
suite runs whole against its thresholds.

The thresholds are caps on uncovered counts, not rounded percentages: one
additional uncovered item fails. Tighten them as coverage improves; never
exclude code to meet them. Core covers every line and function, and web every
statement; the server caps its statements at 1 uncovered (ADR 0023).

Core branches are reported, not gated: the aggregate count drifts between runs
of the same code. The branch column still
prints in every report, and CI keeps the merged numbers as artifacts
(`server-coverage`, `merged-source-coverage`). Most uncovered branches are
reachable and untested; the goal stays 100%.

A coverage ignore is allowed only as ADR 0012 lists, with its reason
in the comment. Read the generated report and exclusions, not an old
percentage in documentation, to assess the current code.

A `packages/shared` module driven only from the server and web suites reads as
uncovered in shared's own report.

To see the numbers CI will report, run `pnpm coverage:ci`
(`tools/ci-coverage.mjs`, #1201). It shards and merges both core suites as CI
does, each run on a fresh local database whose address carries a password,
then prints each suite's uncovered counts and drops the databases. Logs land
in `.coverage-ci/`; `--only=server|web` runs one suite, `--jobs=N` sets how
many runs go side by side (default 3). It uses the local Postgres only, so
anything CI measures through another service (MySQL, until #1199) is outside
its numbers. A plain `vitest run --coverage` counts differently: it is one
run, not merged shards.

### Merged web coverage

The web number that decides which component tests to write is ONE report over
both web suites. A screen e2e already drives is covered; component tests go
where the merged report is still red.

```bash
rm -rf apps/web/.nyc_output        # or old runs are summed in
pnpm --filter web test:coverage    # jsdom run → .nyc_output/jsdom.json
pnpm --filter web coverage:e2e     # isolated e2e, instrumented → .nyc_output/e2e-*.json
pnpm --filter web coverage:merged  # → apps/web/coverage-merged/index.html
```

- `coverage:e2e` sets `E2E_COVERAGE=1`; only then does Playwright start the web
  server with `VITE_COVERAGE=true`, which adds `vite-plugin-istanbul` (the
  normal dev server and `vite build` never see it). Tests get 60s instead of 30s.
- `e2e/fixtures.ts` collects `window.__coverage__` from every page of both
  fixtures, including contexts a spec creates through `browser.newContext()`.
  Before navigation it transfers maps directly to Node, including across
  origins; `sessionStorage` carries fallback counters. Per-document deltas
  prevent counting the same execution twice.
- `scripts/coverage-merge.mjs` remaps each input to source lines *before*
  merging (`nyc merge` would add served-code counters to source-level ones).
  It uses Vitest's Istanbul remapper to retain implicit branch arms, and
  refuses incompatible statement, function or branch inventories. The merge
  command first runs a regression test using genuine instrumented executions.
  It requires both suites and refuses missing executable source files,
  including the SPA and gallery entries.
- CI partitions component and browser files across isolated runners, each
  with one worker and its own PostgreSQL. `tools/ci-shards.mjs` records actual
  successful file execution and artifact hashes. The collecting jobs reject
  missing, duplicate, stale or altered producers and require the configured
  file inventory exactly once. `unit-web` replays all component blobs under
  the unchanged jsdom thresholds; `coverage-merged` combines that report with
  every browser map under the existing source-level gates. Served journeys
  and tours run independently; the required `e2e` check requires them and
  the smoke test. To run E2E beside `./init.sh`, move the ports and
  give it a private `DATABASE_URL`.
- Both web suites strip comments before instrumenting, so a coverage hint
  before a statement must be a legal comment —
  `/* istanbul ignore next -- <reason> @preserve */`; one inside an expression
  (the argument of `.catch(...)`) survives as it is.


### Mutation testing

```bash
npm ci --prefix tools/mutation --no-audit --no-fund
npm test --prefix tools/mutation
```

This pinned Stryker runner copies the current shared source and tests into a
disposable directory; it never mutates the checkout or touches a database.
It runs every shared test, mutating the route, date, row-title and person-scope
modules listed in `tools/mutation/stryker.config.json`. Its score describes
that slice, not the backend or the whole project. Reports are written under
`tools/mutation/reports/` and there is no mutation-score gate.

The runner uses forks because changing `process.env.TZ` does not change
Date's clock inside Node worker threads. A survivor means a mutation was not
detected: inspect the contract and add a discriminating assertion where
needed. It is not evidence that the original code is unused. Remove code
only after checking real callers and reachability; keep equivalent mutants,
uncovered mutants and runtime errors distinct from assertion kills.
