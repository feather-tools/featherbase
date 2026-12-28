#!/usr/bin/env node
// What stands out in the tests a change adds, said and never refused (#1656; docs/TESTING.md, "The notices").
//
// Each notice is a question, not a rule: change the test, or keep it and write the reason in the file, on one line:
//   // why browser: only a browser lays the list out over the page
// Either way the work goes on, and whoever reviews reads the reasons. It always exits 0. Only test files that are new, or
// gained the thing since the merge base with main, are looked at: what was there before is not this change's to explain.
//
//   node tools/test-notices.mjs                      the notices, and the reasons given, as markdown for the PR
//   node tools/test-notices.mjs --times              also runs the changed test files, and says which tests are slow
//   node tools/test-notices.mjs --promises <file|->  a markdown table (promise | who decides it | test): tests it names
//                                                    that are not there
//   node tools/test-notices.mjs --hook               a Claude Code hook (.claude/settings.json): reads the call on stdin
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const SLOW_MS = 5000

const isTest = (file) => /\.(test|spec|tour)\.[cm]?[jt]sx?$/.test(file)
const isTour = (file) => /\.tour\.ts$/.test(file)
const inBrowser = (file, text) => /\.spec\.ts$/.test(file) || /from ['"]@playwright\/test['"]/.test(text)
const onScreen = (file) => /(^|\/)(apps\/web\/test|platform-suite\/web)\//.test(file)
const SESSION = /\b(onScreen|screenSession|renderSession|createSession)\s*\(|\bsession\b/

export const KINDS = {
  browser: {
    found: (file, text) => !isTour(file) && inBrowser(file, text),
    says: 'is a browser test outside the tours. A person\'s everyday journey is a tour (`apps/web/tours`); most of the rest runs faster without a browser.',
  },
  'pretend server': {
    found: (file, text) => onScreen(file) && (/\bas PlatformCalls\b/.test(text) || /: PlatformCalls = \{(?!\s*\.\.\.)/.test(text)
      || /stubGlobal\(\s*['"]fetch['"]/.test(text) || /spyOn\(\s*(globalThis|window)\s*,\s*['"]fetch['"]\s*\)\s*\.mock/.test(text)),
    says: 'uses a pretend server, which only does what we believe the real one does. The real one is there: `test` from `./pg-test`. A pretend one is right when the answer must be late, or fail, at one exact moment.',
  },
  raw: {
    found: (file, text) => (onScreen(file) || isTour(file) || inBrowser(file, text)) && !SESSION.test(text)
      && /\b(userEvent|fireEvent)\.|\bpage(\(\))?\.(getBy|locator|click|fill)/.test(text),
    says: 'drives the screen with raw Testing Library or Playwright. In the Session\'s words (`onScreen().clickButton(\'Save\')`) a person can read it too; raw code goes in a named `.step(…)`.',
  },
}
const SLOW = 'takes long, and everyone who merges waits for it.'

const REASON = /^\s*(?:\/\/|\*|\{?\/\*)\s*why (browser|pretend server|raw|slow):[ \t]*(\S.*?)[ \t]*(?:\*\/\}?)?$/gm
export const reasonsIn = (text) => [...text.matchAll(REASON)].map(([, kind, reason]) => ({ kind, reason }))

/** The notices for one test file; `before`: its text at the merge base, if it was there. */
export function noticesFor(file, text, before = '') {
  if (!isTest(file)) return []
  const given = new Set(reasonsIn(text).map((reason) => reason.kind))
  return Object.entries(KINDS)
    .filter(([kind, { found }]) => found(file, text) && !given.has(kind) && !(before && found(file, before)))
    .map(([kind, { says }]) => ({ file, kind, says }))
}

/** The slow ones of a Vitest JSON report, in files that don't say why. */
export function slowOnes(report, { root = ROOT, read = (file) => readFileSync(file, 'utf8') } = {}) {
  return report.testResults.flatMap((suite) => {
    if (reasonsIn(read(suite.name)).some((reason) => reason.kind === 'slow')) return []
    return suite.assertionResults.filter((one) => one.duration > SLOW_MS)
      .map((one) => ({ file: relative(root, suite.name), kind: 'slow', says: `"${one.title}" took ${(one.duration / 1000).toFixed(1)} s: it ${SLOW}` }))
  })
}

/** The tests a table of promises names. The last column names one, or several in backticks. */
export function promisedTests(markdown) {
  const rows = markdown.split('\n').filter((line) => /^\s*\|.*\|\s*$/.test(line)).map((line) => line.trim().slice(1, -1).split(/(?<!\\)\|/).map((cell) => cell.trim()))
  const head = rows.findIndex((cells) => /^promise$/i.test(cells[0]) && cells.length >= 3)
  if (head < 0) return []
  return rows.slice(head + 1).filter((cells) => !/^:?-+:?$/.test(cells[0])).map((cells) => {
    const named = [...cells.at(-1).matchAll(/`([^`]+)`/g)].map(([, name]) => name)
    return { promise: cells[0], tests: named.length ? named : [cells.at(-1)].filter(Boolean) }
  })
}
const plain = (text) => text.replace(/\\(['"`])/g, '$1')
export function missingTests(promises, texts) {
  const all = texts.map(plain)
  return promises.flatMap(({ promise, tests }) => tests.length
    ? tests.filter((name) => !all.some((text) => text.includes(plain(name)))).map((name) => ({ promise, name }))
    : [{ promise, name: null }])
}

const line = ({ file, kind, says }) => `- \`${file}\` ${says} Keep it with \`// why ${kind}: …\`.`
export function report(notices, reasons) {
  const out = []
  if (notices.length) out.push('**Worth a look in these tests.** Change it, or keep it and write the reason in the file; nothing is refused, and when a rule itself is wrong for what is needed, say so on the PR.', '', ...notices.map(line))
  if (reasons.length) out.push(...(out.length ? [''] : []), '**Kept, with the reason:**', '', ...reasons.map(({ file, kind, reason }) => `- \`${file}\`, ${kind}: ${reason}`))
  return out.join('\n')
}

// ---- the change in this checkout ----
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 << 20 })
const tried = (work, otherwise) => { try { return work() } catch { return otherwise } }

function base() {
  for (const main of ['origin/main', 'main']) {
    const found = tried(() => git('merge-base', 'HEAD', main).trim(), '')
    if (found) return found
  }
  return 'HEAD'
}
/** Test files this change touches, uncommitted ones included, each with where it was at the base (null: new). */
function changed(from) {
  const files = new Map()
  for (const entry of git('diff', '--name-status', '-M', from).trim().split('\n').filter(Boolean)) {
    const [status, was, now = was] = entry.split('\t')
    if (status !== 'D') files.set(now, status === 'A' ? null : was)
  }
  for (const file of git('ls-files', '--others', '--exclude-standard').trim().split('\n').filter(Boolean)) files.set(file, null)
  return [...files].filter(([file]) => isTest(file) && existsSync(join(ROOT, file)))
}
function look(files, from) {
  const read = files.map(([file, was]) => ({ file, text: readFileSync(join(ROOT, file), 'utf8'), before: was ? tried(() => git('show', `${from}:${was}`), '') : '' }))
  return {
    notices: read.flatMap(({ file, text, before }) => noticesFor(file, text, before)),
    reasons: read.flatMap(({ file, text }) => reasonsIn(text).map((reason) => ({ file, ...reason }))),
  }
}

function times(files) {
  const out = mkdtempSync(join(tmpdir(), 'test-notices-'))
  try {
    return ['apps/server', 'apps/web', 'packages/shared'].flatMap((folder, i) => {
      const mine = files.map(([file]) => file).filter((file) => file.startsWith(`${folder}/test/`)).map((file) => relative(folder, file))
      if (!mine.length) return []
      const to = join(out, `${i}.json`)
      spawnSync('pnpm', ['exec', 'vitest', 'run', ...mine, '--reporter=json', `--outputFile=${to}`], { cwd: join(ROOT, folder), stdio: 'ignore' })
      return existsSync(to) ? slowOnes(JSON.parse(readFileSync(to, 'utf8'))) : [{ file: folder, kind: 'slow', says: 'could not be timed: its tests did not run.' }]
    })
  } finally { rmSync(out, { recursive: true, force: true }) }
}

/** What a hook adds to the conversation: context, never a decision. */
export function hookAnswer(call, see) {
  const event = call.hook_event_name
  let text = ''
  if (['Write', 'Edit', 'MultiEdit'].includes(call.tool_name)) text = see.file(call.tool_input?.file_path ?? '')
  else if (call.tool_name === 'Bash' && /\bgh\s+pr\s+(ready|merge)\b/.test(call.tool_input?.command ?? '')) text = see.change()
  return text ? JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }) : ''
}

function main(args) {
  const from = base()
  if (args.includes('--hook')) {
    const answer = hookAnswer(JSON.parse(readFileSync(0, 'utf8')), {
      file: (path) => {
        const file = relative(ROOT, path)
        if (!isTest(file)) return ''
        return report(look(changed(from).filter(([one]) => one === file), from).notices, [])
      },
      change: () => { const { notices, reasons } = look(changed(from), from); return report(notices, reasons) },
    })
    if (answer) console.log(answer)
    return
  }
  const at = args.indexOf('--promises')
  if (at >= 0) {
    const promises = promisedTests(readFileSync(args[at + 1] === '-' ? 0 : args[at + 1], 'utf8'))
    const texts = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter((file) => isTest(file) && existsSync(join(ROOT, file))).map((file) => readFileSync(join(ROOT, file), 'utf8'))
    const missing = missingTests(promises, texts)
    console.log(!promises.length ? 'No table of promises there: | Promise | Who decides it | Test |'
      : missing.length ? missing.map(({ promise, name }) => name ? `- "${promise}" names a test that is not there: ${name}` : `- "${promise}" names no test`).join('\n')
        : `Each of the ${promises.length} promises names a test that is there.`)
    return
  }
  const files = changed(from)
  const { notices, reasons } = look(files, from)
  if (args.includes('--times')) notices.push(...times(files))
  console.log(report(notices, reasons) || 'Nothing stands out in the tests this change touches.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // It speaks; it never stops anyone, even when it breaks.
  try { main(process.argv.slice(2)) } catch (error) { console.error(`test-notices could not look: ${error.message}`) }
  process.exitCode = 0
}
