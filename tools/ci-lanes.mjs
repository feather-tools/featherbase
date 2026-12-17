// The merge path's test lanes (#1599). A suite's files are packed into lanes by
// their last measured time (tools/ci-timings.json; a file not in it counts as
// the median), so lanes end together instead of one shard holding the slow
// files. Each CI runner runs PROCS lanes side by side, each against a database
// of its own, the way `pnpm coverage:ci` has long run shards on one machine.
// No coverage here: coverage is measured nightly. Equipment's tests run nightly
// only (NIGHTLY_ONLY below).
//
//   node tools/ci-lanes.mjs run <component|server> <runner>   (CI: one runner's lanes)
//   node tools/ci-lanes.mjs plan <component|server>           (print the packing)
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const root = resolve(import.meta.dirname, '..')
export const SUITES = {
  component: { app: 'web', runners: 9 },
  server: { app: 'server', runners: 5 },
}
export const PROCS = 3

// Files the merge path leaves to nightly, which runs every file (unit-server,
// component-shards). Equipment is a client app that is probably unused and
// leaves with the client apps' repository split (#1570); its tests cost about
// six runner-minutes a merge.
export const NIGHTLY_ONLY = [/^\.\.\/\.\.\/client-apps\/[^/]+\/platform-suite\/.*\/equipment[^/]*$/]

/** Pure: the files the merge path runs. */
export function mergePathFiles(files) {
  return files.filter(file => !NIGHTLY_ONLY.some(pattern => pattern.test(file)))
}

/** Pure: files packed into `count` lanes, slowest first onto the lightest lane. */
export function pack(files, timings, count) {
  const known = files.map(file => timings[file]).filter(Number.isFinite).sort((a, b) => a - b)
  const median = known.length ? known[Math.floor(known.length / 2)] : 1
  const cost = file => timings[file] ?? median
  const lanes = Array.from({ length: count }, () => ({ files: [], total: 0 }))
  for (const file of [...files].sort((a, b) => cost(b) - cost(a) || a.localeCompare(b))) {
    const lane = lanes.reduce((best, lane) => (lane.total < best.total ? lane : best))
    lane.files.push(file)
    lane.total += cost(file)
  }
  for (const lane of lanes) lane.files.sort()
  return lanes
}

/** Pure: the lanes one runner takes (runner is 1-based). */
export function lanesFor(lanes, runner, procs = PROCS) {
  return lanes.slice((runner - 1) * procs, runner * procs).map((lane, i) => ({ ...lane, index: (runner - 1) * procs + i + 1 }))
}

async function enumerate(suite) {
  const appRoot = resolve(root, 'apps', SUITES[suite].app)
  const requireApp = createRequire(resolve(appRoot, 'package.json'))
  const { createVitest } = await import(pathToFileURL(requireApp.resolve('vitest/node')))
  const ctx = await createVitest({ root: appRoot, watch: false })
  try {
    return mergePathFiles((await ctx.globTestSpecifications()).map(spec => relative(appRoot, spec.moduleId))).sort()
  } finally { await ctx.close() }
}

async function planFor(suite) {
  const timings = JSON.parse(readFileSync(resolve(import.meta.dirname, 'ci-timings.json'), 'utf8'))[suite] ?? {}
  return pack(await enumerate(suite), timings, SUITES[suite].runners * PROCS)
}

function runLane(suite, lane, base, directory) {
  const { app } = SUITES[suite]
  const appRoot = resolve(root, 'apps', app)
  const database = `featherbase_lane_${lane.index}`
  const created = spawnSync('createdb', [`--maintenance-db=${base}/postgres`, database], { encoding: 'utf8' })
  assert.equal(created.status, 0, `createdb ${database}: ${created.stderr}`)
  const report = resolve(directory, `lane-${lane.index}.json`)
  const log = resolve(directory, `lane-${lane.index}.log`)
  // Absolute paths. Vitest matches a filter as a path prefix, so `a.test.ts`
  // would also take `a.test.tsx`; verify() below fails the lane if it does.
  // Three lanes share a runner and its Postgres, so a test runs up to about
  // twice as slow as alone: the per-test limit doubles to match.
  const args = ['--filter', app, 'exec', 'vitest', 'run', ...lane.files.map(file => resolve(appRoot, file)),
    '--maxWorkers=1', '--testTimeout=30000', '--reporter=dot', '--reporter=json', `--outputFile.json=${report}`]
  const started = Date.now()
  return new Promise(done => {
    const out = createWriteStream(log)
    const child = spawn('pnpm', args, { cwd: root, env: { ...process.env, NODE_ENV: 'test', DATABASE_URL: `${base}/${database}` } })
    child.stdout.pipe(out, { end: false })
    child.stderr.pipe(out, { end: false })
    child.on('close', code => out.end(() => done({ lane, code, report, log, seconds: Math.round((Date.now() - started) / 1000) })))
  })
}

/** Every file of the lane ran, and nothing else did. */
function verify(suite, { lane, report }) {
  const appRoot = resolve(root, 'apps', SUITES[suite].app)
  const result = JSON.parse(readFileSync(report, 'utf8'))
  assert(result.success && result.numPassedTests > 0, `lane ${lane.index}: no successful run`)
  const ran = [...new Set(result.testResults.map(test => relative(appRoot, test.name)))].sort()
  assert.deepEqual(ran, lane.files, `lane ${lane.index}: ran other files than it was given`)
}

async function run(suite, runner) {
  const { runners } = SUITES[suite]
  assert(Number.isInteger(runner) && runner >= 1 && runner <= runners, `runner must be 1..${runners}`)
  const url = process.env.DATABASE_URL
  assert(url, 'DATABASE_URL names the Postgres server the lanes create their databases on')
  const base = url.slice(0, url.lastIndexOf('/'))
  const mine = lanesFor(await planFor(suite), runner)
  const directory = resolve(root, '.ci-lanes', suite)
  rmSync(directory, { recursive: true, force: true })
  mkdirSync(directory, { recursive: true })
  const results = await Promise.all(mine.map(lane => runLane(suite, lane, base, directory)))
  let failed = false
  for (const result of results) {
    let problem = result.code ? `exit ${result.code}` : null
    if (!problem) try { verify(suite, result) } catch (error) { problem = error.message }
    console.log(`${suite} lane ${result.lane.index}: ${result.lane.files.length} files, planned ${Math.round(result.lane.total / 1000)} s, took ${result.seconds} s: ${problem ?? 'ok'}`)
    if (problem) { failed = true; console.log(readFileSync(result.log, 'utf8')) }
  }
  if (failed) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [command, suite, runner] = process.argv.slice(2)
  assert(SUITES[suite], `Expected ${Object.keys(SUITES).join(' or ')}`)
  if (command === 'run') await run(suite, Number(runner))
  else if (command === 'matrix') console.log(`${suite}_runners=${JSON.stringify(Array.from({ length: SUITES[suite].runners }, (_, i) => i + 1))}`)
  else if (command === 'plan') for (const [i, lane] of (await planFor(suite)).entries())
    console.log(`lane ${i + 1}: ${lane.files.length} files, ${Math.round(lane.total / 1000)} s`)
  else throw new Error('Expected run or plan')
}
