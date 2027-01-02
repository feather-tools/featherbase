import { defineConfig } from 'vitest/config'
import { clientSuite } from '../../tools/client-suite.mjs'
import { testWorkers } from '../../tools/test-workers.mjs'

if (process.env.SECURITY_COMMIT_PROOF === '1') {
  const url = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
  if (!url || url.hostname !== '127.0.0.1' || url.port !== '5432'
    || url.pathname !== '/featherbase_security_concurrency_commit_e2e'
    || (process.env.FEATHERBASE_ENV && process.env.FEATHERBASE_ENV !== 'test'))
    throw new Error('Security committed proof requires its disposable local test database')
}

if (process.env.WORKFLOW_COMMIT_PROOF === '1') {
  const url = process.env.DATABASE_URL ? new URL(process.env.DATABASE_URL) : null
  if (!url || url.hostname !== '127.0.0.1' || url.port !== '5432'
    || !/^\/featherbase_[a-z0-9_]+_workflow_commit_e2e$/.test(url.pathname)
    || (process.env.FEATHERBASE_ENV && process.env.FEATHERBASE_ENV !== 'test'))
    throw new Error('Workflow committed proof requires a local test DATABASE_URL naming featherbase_<worker>_workflow_commit_e2e on 127.0.0.1:5432')
}

if (process.env.APP_ACCESS_COMMIT_PROOF === '1') {
  const url = process.env.DATABASE_URL
  if (!url || new URL(url).pathname !== '/featherbase_issue279_access_commit_e2e')
    throw new Error('App access committed proof requires its explicit disposable database')
}

if (process.env.SETTINGS_LOCK_COMMIT_PROOF === '1') {
  const url = process.env.DATABASE_URL
  const name = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : ''
  if (!/^featherbase_[a-z0-9_]+_settings_commit_e2e$/.test(name))
    throw new Error('Settings lock committed proof requires explicit DATABASE_URL naming featherbase_<worker>_settings_commit_e2e')
}

if (process.env.FIRST_SIGN_IN_COMMIT_PROOF === '1') {
  const url = process.env.DATABASE_URL
  const name = url ? decodeURIComponent(new URL(url).pathname.slice(1)) : ''
  if (!/^featherbase_[a-z0-9_]+_first_sign_in_commit_e2e$/.test(name))
    throw new Error('First sign-in committed proof requires explicit DATABASE_URL naming featherbase_<worker>_first_sign_in_commit_e2e')
}

// Opt-in committed writes must reject shared/default databases before global
// setup migrates or clears test telemetry. Each reviewer chooses their own DB.
const proof = Object.entries(process.env).some(([name, value]) => name.endsWith('_COMMIT_PROOF') && value === '1')

// Every other run gives each worker a Postgres database of its own (#1981,
// test/worker-databases.ts), so files run side by side: `drainJobs()` drains
// every queued job of its database, and files that shared one stole each
// other's. Within a file, tests run in order. `--maxWorkers` changes how many.
export default defineConfig({
  plugins: [clientSuite(import.meta.dirname)],
  test: {
    // A client's own tests that need this suite's harness live with the client
    // (client-apps/<client>/platform-suite/server) and leave with it (#1570).
    include: ['**/*.{test,spec}.?(c|m)[jt]s?(x)', '../../client-apps/*/platform-suite/server/**/*.test.ts'],
    maxWorkers: proof ? 1 : testWorkers(),
    // The mock OAuth provider is opt-in (it mints a session for any typed
    // email). The suite drives it deliberately, so it opts in here; the
    // fail-closed test deletes this var for the length of one test.
    env: { ALLOW_MOCK_OAUTH: '1' },
    // Files side by side make each test slower than it is alone, and long
    // end-to-end flows on a busy machine pass 15 seconds. CI's lanes allow the same.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    globalSetup: [proof ? './test/global-setup.ts' : './test/worker-databases-setup.ts'],
    setupFiles: ['./test/worker-database-env.ts'],
    server: {
      deps: {
        // feather-testing-postgres ships raw TypeScript (`main: src/index.ts`,
        // no build step). Vitest does not transform node_modules by default,
        // so it must be inlined to be compiled like source.
        inline: ['feather-testing-postgres'],
      },
    },
    // Collected only by `pnpm test:coverage` (vitest run --coverage), never by
    // the default `pnpm test` — day-to-day runs stay fast.
    //
    // Scope is `src/` and nothing else. `migrations/` sits outside it by
    // construction: they are applied once by a separate `tsx src/migrate.ts`
    // process before the suite starts, so no test process ever loads them and
    // they would report a permanent, unfixable 0%. They are
    // also append-only history — a shipped migration is never edited — so
    // "cover it with a test" is not a thing one can do to them.
    //
    // The e2e suite is out of scope too: it drives a live stack over HTTP from
    // a separate Playwright process, so nothing it exercises is attributable
    // here. Coverage numbers below therefore describe the unit suite alone.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: [
        // ADR 0012: this boundary needs the hosted MotherDuck service and a
        // live token. Token validation and query construction remain covered.
        'src/motherduck-hosted.ts',
      ],
      reporter: ['text', 'json-summary'],
      // Without this a single failing test suppresses the report entirely
      // (v8's default), which hides the numbers exactly when they are most
      // useful for diagnosing what a broken run stopped exercising.
      reportOnFailure: true,
      // Measured and enforced nightly (#1599). Negative thresholds cap uncovered counts, not percentages;
      // 100 means none uncovered (a cap of -0 would read as a 0% floor).
      // Tighten these caps as coverage improves; never exclude code to meet
      // them. An additional uncovered item fails even if % rounds up.
      // Stage 1 (lines, statements, functions): measured on a fresh database,
      // the full suite on PostgreSQL 18, as CI merges it.
      // One statement is left (collection-import.ts key analysis, `if
      // (hidden) continue`), capped as a count until it is reached or, after
      // research, marked inline (ADR 0023).
      // Branches are reported, not gated: the aggregate count
      // moved between runs of the same code and turned main red with nothing
      // at fault. Most uncovered branches are reachable and still untested.
      thresholds: {
        lines: 100,
        statements: -1,
        functions: 100,
      },
    },
  },
})
