#!/usr/bin/env node
// Decides which CI suites a change needs (ADR 0014 section 5). Reads the
// changed paths, one per line, from stdin and appends key=value lines to
// $GITHUB_OUTPUT. Anything it does not recognise runs everything, and a failure
// here runs everything too: test.yml treats a missing answer as "run it".
import { appendFileSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const EVERYTHING = new Set(['server', 'web', 'e2e', 'client', 'example'])
const TEMPLATE_FILES = new Set(['.copier-answers.yml', 'opencode.json', 'skills-lock.json', 'scripts/create-labels.sh'])

/** The suites one changed path needs. An empty set is docs: the fast checks only. */
export function suitesFor(path) {
  // Read by the server suite and by check:env, so not prose.
  if (path === 'docs/DEPLOY.md') return new Set(['server', 'client'])
  // A spec's fenced scenarios are run by scenario(...) tests in the server and
  // web suites (#1070), so a spec is not prose.
  if (/^openspec\/.*\/spec\.md$/.test(path)) return new Set(['server', 'web'])
  const prose = path.endsWith('.md') && !path.includes('/fixtures/') && !/^client-apps\/[^/]+\/instances\//.test(path)
  if (prose || /^(docs|openspec|\.claude|\.agents|\.amp)\//.test(path) || path === 'LICENSE') return new Set()
  // The shared process template's files, which `copier update` brings (#753).
  if (path.startsWith('.opencode/') || TEMPLATE_FILES.has(path)) return new Set()
  if (path.startsWith('client-apps/')) return new Set(['client'])
  if (path.startsWith('example-apps/')) return new Set(['example'])
  if (path.startsWith('apps/server/')) return new Set(['server', 'client'])
  if (path.startsWith('apps/web/')) return new Set(['web', 'e2e'])
  return EVERYTHING
}

/**
 * The answer for test.yml. A pull request runs nothing until a label asks:
 * `run-ci` for the suites its paths need, `run-all` for everything, `run-e2e`
 * for its paths plus e2e. The merge queue and manual runs run everything. No changed paths
 * means the diff told us nothing, so everything runs.
 */
export const ASK_LABELS = ['run-ci', 'run-all', 'run-e2e']

export function decide({ event, labels = [], files }) {
  // A pull request runs nothing real until asked (#1596): the one full run of a
  // change is the merge queue's. The gates still report, so it can enter the queue.
  if (event === 'pull_request' && !labels.some(label => ASK_LABELS.includes(label))) {
    return { ci: false, platform_checks: false, server: false, web: false, e2e: false,
      client_apps: false, tasker_tests: false, coverage_merged: false }
  }
  const scoped = event === 'pull_request' && !labels.includes('run-all') && files.length > 0
  const suites = new Set(scoped ? files.flatMap(file => [...suitesFor(file)]) : EVERYTHING)
  if (scoped && labels.includes('run-e2e')) suites.add('e2e')
  const server = suites.has('server')
  const web = suites.has('web')
  const e2e = suites.has('e2e')
  return {
    // The jobs that always ran: checks' fast half, base-quick-start, tours.
    ci: true,
    // Everything beyond the fast checks: building the apps and both typechecks.
    platform_checks: server || web,
    server,
    web,
    e2e,
    client_apps: suites.has('client'),
    // Tasker's own layers, unless the full web suite and runtime-coverage
    // already run them.
    tasker_tests: suites.has('example') && !web,
    // runtime-coverage and the merge of its report with the web suite's.
    coverage_merged: web,
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const files = readFileSync(0, 'utf8').split('\n').filter(Boolean)
  const decision = decide({ event: process.env.EVENT, labels: JSON.parse(process.env.LABELS || '[]') ?? [], files })
  const lines = Object.entries(decision).map(([key, value]) => `${key}=${value}`)
  console.log(`${files.length} changed path(s)\n${lines.join('\n')}`)
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join('  \n')}\n`)
}
