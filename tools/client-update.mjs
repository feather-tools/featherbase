#!/usr/bin/env node
/**
 * Brings a client's apps repository to a newer Featherbase version (#1887). Run by the reusable workflow
 * .github/workflows/client-update.yml, in two jobs:
 *
 *   node tools/client-update.mjs prepare --client <folder> --out <folder>
 *     Picks the newest version whose server image is published, moves the client's pin, repacks the platform's
 *     packages, and builds each site's image, which runs the apps' tests. It needs no secret and changes nothing
 *     outside its folders: what it found is <out>/result.json, <out>/update.patch and <out>/message.md.
 *
 *   node tools/client-update.mjs deliver --client <folder> --out <folder> --safe-updates <wait|go-live> --tell <login>
 *     Acts on it: pushes a safe update to the client's main, or opens or updates the one message its owner gets.
 *     It runs no code of the update. It needs GH_TOKEN, and GITHUB_REPOSITORY, which is the client's.
 *
 * What is safe is in decide(). Both folders are git checkouts with their whole history; the platform is this one.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { readNote } from './migration-notes.mjs'

const IMAGE = 'feather-tools/featherbase-server'
const PLATFORM = 'feather-tools/featherbase'
const MIGRATIONS = 'apps/server/migrations'
/** The one branch an update waits on, and the label of the one issue that says it can't. */
export const BRANCH = 'featherbase-update'
const PIN = /^ARG FEATHERBASE_SHA=([0-9a-f]{40})$/m
const BOT = { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' }

const run = (command, args, cwd, options = {}) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...options })
const git = (cwd, ...args) => run('git', args, cwd).trim()
const lines = (text) => text.split('\n').filter(Boolean)
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

// ---- What is new ----------------------------------------------------------------------------------------------------

/** The platform commit a client's Dockerfile pins. */
export function pinOf(dockerfile) {
  const pin = PIN.exec(dockerfile)
  if (!pin) throw new Error('The Dockerfile has no line "ARG FEATHERBASE_SHA=<40-character commit>": docs/DEPLOY.md, "Keeping a client up to date"')
  return pin[1]
}

/** The newest version after `from` whose image is published; null when there is none. */
export async function newestPublished(platform, from, tip, isPublished) {
  if (spawnSync('git', ['merge-base', '--is-ancestor', from, tip], { cwd: platform }).status !== 0) throw new Error(`${from} is not a version on Featherbase's main`)
  for (const sha of lines(git(platform, 'rev-list', '--first-parent', `${from}..${tip}`))) if (await isPublished(sha)) return sha
  return null
}

/** The registry's own answer; the image is public, so no token is needed. */
async function imageIsPublished(sha) {
  const { token } = await (await fetch(`https://ghcr.io/token?scope=repository:${IMAGE}:pull`)).json()
  const answer = await fetch(`https://ghcr.io/v2/${IMAGE}/manifests/${sha}`, {
    method: 'HEAD',
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, application/vnd.docker.distribution.manifest.v2+json' },
  })
  if (answer.ok) return true
  if (answer.status === 404) return false
  throw new Error(`ghcr.io answered ${answer.status} for ${sha}`)
}

/** Whether the client's main once ran a version newer than `from`: somebody took an update back. */
export function wentBack(client, platform, from) {
  const pins = lines(git(client, 'log', '--first-parent', '--format=%H', '--', 'Dockerfile')).map((sha) => PIN.exec(git(client, 'show', `${sha}:Dockerfile`))?.[1])
  return [...new Set(pins)].some((pin) => pin && pin !== from && spawnSync('git', ['merge-base', '--is-ancestor', from, pin], { cwd: platform, stdio: 'ignore' }).status === 0)
}

/**
 * The database changes the update runs: what each says of itself. One that says nothing counts as "can't be undone".
 * Read from this checkout, which is newer than the update: a note put right later counts at once.
 */
export function databaseChanges(platform, from, to) {
  return lines(git(platform, 'diff', '--no-renames', '--name-only', '--diff-filter=A', from, to, '--', MIGRATIONS)).sort().map((file) => {
    const name = file.slice(MIGRATIONS.length + 1)
    const at = spawnSync('git', ['cat-file', '-e', `HEAD:${file}`], { cwd: platform, stdio: 'ignore' }).status === 0 ? 'HEAD' : to
    return { file: name, ...(readNote(git(platform, 'show', `${at}:${file}`)) ?? { changes: null, undo: false, why: null }) }
  })
}

/** What a site runs; anything else a merge touches (tests, documents, tools) its people never meet. */
const REACHES_A_SITE = /^(apps\/(server|web)\/(src|migrations|seeds|public)|packages\/(ui-kit|sdk|shared)\/(?!.*(test|stories|look-kit)))/

/** A merge's words, safe to show in another repository: no issue number of ours read as one of theirs, nobody named. */
export const plainTitle = (text) => text
  .replace(/\s*[[(]#\d[^\])]*[\])]/g, '').replace(/(^|\s)#(\d+)/g, `$1${PLATFORM}#$2`).replace(/@(?=\w)/g, '@\u200b').replace(/[<>]/g, (c) => (c === '<' ? '&lt;' : '&gt;')).trim()

/** The merges between two versions, newest first: the title of each that reaches a site, and how many do not. */
export function whatIsNew(platform, from, to) {
  const titles = []
  let unseen = 0
  for (const sha of lines(git(platform, 'rev-list', '--first-parent', `${from}..${to}`))) {
    const [subject, ...body] = lines(git(platform, 'log', '-1', '--format=%B', sha))
    const reaches = lines(git(platform, 'diff', '--name-only', `${sha}^1`, sha)).some((file) => REACHES_A_SITE.test(file) && !/\.(test|stories)\./.test(file))
    if (reaches) titles.push(plainTitle(/^Merge pull request/.test(subject) && body[0] ? body[0] : subject))
    else unseen++
  }
  return { titles, unseen }
}

// ---- Prepare: the update, built and tested --------------------------------------------------------------------------

/** The client's sites, as FEATHERBASE_INSTANCE names them. */
export function sitesOf(client) {
  const { name } = JSON.parse(readFileSync(join(client, 'featherbase-repo.json'), 'utf8'))
  const sites = readdirSync(join(client, 'sites')).filter((file) => file.endsWith('.json')).sort()
  if (!sites.length) throw new Error('sites/ holds no site: nothing would be tested')
  return sites.map((file) => `${name}/${file.slice(0, -5)}`)
}

/** Repacks what .featherbase/ holds at the version in `source`, and the lockfile's word for it. */
function repack(client, source, out) {
  const folder = join(client, '.featherbase')
  const held = readdirSync(folder).filter((file) => file.endsWith('.tgz'))
  // A repository that inherits the platform's skills is packed in place, which brings them too (shared-skills.mjs).
  const target = existsSync(join(folder, 'shared-skills.json')) ? folder : join(out, 'packed')
  // Its staging folder beside the target: a pack is moved, and a move can't cross disks (#1884).
  const staging = join(out, 'staging')
  mkdirSync(staging, { recursive: true })
  run('pnpm', ['install', '--frozen-lockfile'], source, { stdio: 'inherit' })
  run('node', ['tools/pack-app-packages.mjs', target], source, { stdio: 'inherit', env: { ...process.env, TMPDIR: staging } })
  for (const file of readdirSync(target).filter((name) => name.endsWith('.tgz'))) {
    if (held.includes(file)) { if (target !== folder) copyFileSync(join(target, file), join(folder, file)) }
    else rmSync(join(target, file))
  }
  const packed = () => Object.entries(JSON.parse(readFileSync(join(client, 'package-lock.json'), 'utf8')).packages)
    .filter(([, entry]) => entry.resolved?.startsWith('file:.featherbase/'))
  run('npm', ['update', ...packed().map(([at]) => at.replace(/^.*node_modules\//, '')), '--ignore-scripts', '--no-audit', '--no-fund'], client, { stdio: 'inherit' })
  for (const [at, { resolved, integrity }] of packed()) {
    const made = `sha512-${createHash('sha512').update(readFileSync(join(client, resolved.slice('file:'.length)))).digest('base64')}`
    if (made !== integrity) throw new Error(`package-lock.json still names an earlier pack of ${at}`)
  }
}

/** The client's own image build, as its host runs it, for each site. */
export function buildSites(client, out) {
  const log = join(out, 'build.log')
  writeFileSync(log, '')
  for (const site of sitesOf(client)) {
    console.log(`Building ${site}, with its apps' tests`)
    // Its output goes to a file: a failing test's words are the message's.
    const built = spawnSync('sh', ['-c', 'exec docker build --progress=plain --platform linux/amd64 --build-arg "FEATHERBASE_INSTANCE=$1" . >>"$2" 2>&1', 'sh', site, log], { cwd: client })
    if (built.status !== 0) return { passed: false, ...whatFailed(readFileSync(log, 'utf8')) }
  }
  return { passed: true }
}

/** What a build's output says went wrong: each app's failing tests (tools/test-apps.mjs), or that it did not build. */
export function whatFailed(log) {
  // Docker writes "#31 12.34 " before each line a step says, and repeats the last ones after it.
  const said = log.split('\n').map((line) => line.replace(/^#\d+ (?:\d+\.\d+ ?)?/, '').replace(/\u001b\[[\d;]*m/g, ''))
  const failures = []
  let app = null
  for (const line of said) {
    const heading = /^== (.+), (\S+): (FAILED|passed)$/.exec(line)
    if (heading) { app = heading[3] === 'FAILED' ? { app: heading[1], tests: 0, failed: 0, names: [] } : null; if (app) failures.push(app) }
    if (!app) continue
    if (/^STOP: /.test(line)) { app = null; continue }
    // Node's own test summary, or that of an app's check of its requirements (featherbase-app-spec).
    const count = /^ℹ (tests|fail) (\d+)$/.exec(line)
    if (count) app[count[1] === 'fail' ? 'failed' : 'tests'] += Number(count[2])
    const requirements = /^(\d+) requirements: \d+ pass, (\d+) fail\b/.exec(line)
    if (requirements) { app.tests += Number(requirements[1]); app.failed += Number(requirements[2]) }
    const name = (/^\s*✖ (.+?) \(\d[\d.]*ms\)$/.exec(line) ?? /^[A-Z][\w ]*? \d+\.\d+ (.+?)\s+-> \w+, fails$/.exec(line))?.[1]
    if (name && !app.names.includes(name)) app.names.push(name)
  }
  const tail = said.filter((line) => line.trim()).slice(-40).join('\n')
  return { failures: failures.filter((one, i) => failures.findIndex((other) => other.app === one.app) === i), tail }
}

export async function prepare({ client, platform, out, tip = 'origin/main', isPublished = imageIsPublished, pack = repack, build = buildSites }) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const dockerfile = join(client, 'Dockerfile')
  const from = pinOf(readFileSync(dockerfile, 'utf8'))
  const base = git(client, 'rev-parse', 'HEAD')
  const to = await newestPublished(platform, from, tip, isPublished)
  const keep = (result) => { writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`); return result }
  if (!to) return keep({ base, from, to: null })

  console.log(`From ${from} to ${to}`)
  const source = join(out, 'platform')
  git(platform, 'worktree', 'add', '--detach', source, to)
  let built
  try {
    writeFileSync(dockerfile, readFileSync(dockerfile, 'utf8').replace(PIN, `ARG FEATHERBASE_SHA=${to}`))
    await pack(client, source, out)
    built = await build(client, out)
  } finally { git(platform, 'worktree', 'remove', '--force', source) }
  git(client, 'add', '--', ...['Dockerfile', 'package-lock.json', '.featherbase', '.claude/skills'].filter((path) => existsSync(join(client, path))))
  // The patch as bytes: it holds the packed packages.
  writeFileSync(join(out, 'update.patch'), run('git', ['diff', '--cached', '--binary', '--no-ext-diff'], client, { encoding: 'buffer' }))
  const result = { base, from, to, built, wentBack: wentBack(client, platform, from), database: databaseChanges(platform, from, to), news: whatIsNew(platform, from, to) }
  writeFileSync(join(out, 'message.md'), Object.values(message(result)).join('\n\n'))
  return keep(result)
}

// ---- Decide, and say so ---------------------------------------------------------------------------------------------

/**
 * 'nothing' | 'failed' | 'waits' | 'goes live'. Safe: every test passed, every database change can be undone, and nobody
 * took an update back. Until the owner says yes to one again, the job would only bring back what they took out.
 */
export function decide(result, safeUpdates) {
  if (!['wait', 'go-live'].includes(safeUpdates)) throw new Error(`safe-updates is "wait" or "go-live", not "${safeUpdates}"`)
  if (!result.to) return 'nothing'
  if (!result.built.passed) return 'failed'
  return safeUpdates === 'go-live' && !result.wentBack && result.database.every((change) => change.undo) ? 'goes live' : 'waits'
}

const capital = (word) => word[0].toUpperCase() + word.slice(1)
const NEWS = 25

/** The words the owner reads: a pull request's when the update can be taken, an issue's when it can't. */
export function message({ from, to, built, wentBack = false, database, news }) {
  const forGood = database.filter((change) => !change.undo)
  const undoable = database.filter((change) => change.undo)
  const total = news.titles.length + news.unseen
  const said = (change) => (change.changes ? `- ${change.changes}` : `- \`${change.file}\` does not say what it changes.`)
  const parts = []
  let title
  if (!built.passed) {
    const apps = built.failures.map((one) => capital(one.app))
    title = `Featherbase update stopped: ${apps.length ? `${apps.join(' and ')} ${apps.length === 1 ? 'fails its' : 'fail their'} tests` : 'the site could not be built'}`
    parts.push('**The site is unchanged, and there is nothing for you to press.** Somebody has to fix this first.')
    if (built.failures.length) parts.push('## What failed', built.failures.map((one) =>
      `- **${capital(one.app)}**${one.tests ? `: ${one.failed} of ${one.tests} checks` : ''}${one.names.slice(0, 15).map((name) => `\n  - ${plainTitle(name)}`).join('')}${one.names.length > 15 ? `\n  - and ${one.names.length - 15} more` : ''}`).join('\n'))
    else parts.push('## What the build said last', `\`\`\`\n${built.tail.replaceAll('```', "'''")}\n\`\`\``)
  } else {
    title = `Featherbase update waiting: ${forGood.length ? `${plural(forGood.length, 'change')} can't be undone` : wentBack ? 'you went back from a newer version' : database.length ? 'everything can be undone' : 'no database change'}`
    if (wentBack) parts.push('This site once ran a newer version than now, and somebody went back. Check that the reason is gone; until you say yes to an update, none goes live by itself.')
    parts.push(`All tests passed. ${forGood.length ? 'It waits for you because part of it can\'t be undone.' : 'Everything in it can be undone.'}`)
  }
  if (forGood.length) parts.push("## Can't be undone", forGood.map((change) => `${said(change)}${change.why ? ` ${change.why}` : ''}`).join('\n'))
  if (undoable.length) parts.push('## Can be undone', undoable.map(said).join('\n'))
  parts.push(`## What is new (${plural(total, 'change')})`, [
    ...news.titles.slice(0, NEWS).map((title) => `- ${title}`),
    ...(news.titles.length > NEWS ? [`- and ${news.titles.length - NEWS} more`] : []),
    ...(news.unseen ? [`- ${plural(news.unseen, 'change')} to tests, documents and tools, which nobody meets on the site`] : []),
  ].join('\n'))
  if (built.passed) parts.push('## To say yes', `Press **Merge**. The site updates by itself some minutes later.${forGood.length ? ' Check first that today\'s backup is there.' : ''} To wait, do nothing: this message is brought up to date with each new version.`)
  else parts.push('## For whoever fixes it', `The update is on the branch \`${BRANCH}\`. The next run replaces it, so work on a branch of your own.`)
  parts.push(`<sub>From [${from.slice(0, 9)}](https://github.com/${PLATFORM}/commit/${from}) to [${to.slice(0, 9)}](https://github.com/${PLATFORM}/commit/${to}).</sub>`)
  return { title, body: parts.join('\n\n') }
}

// ---- Deliver: the only part that changes anything -------------------------------------------------------------------

const ghCli = (...args) => run('gh', args, undefined).trim()
const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000))

const openOnes = (gh, kind) => JSON.parse(gh(kind, 'list', '--state', 'open', ...(kind === 'pr' ? ['--head', BRANCH] : ['--label', BRANCH]), '--json', 'number'))
const close = (gh, kind, found) => { for (const { number } of found) gh(kind, 'close', String(number), '--comment', 'A newer run replaced this.') }

/**
 * One open message at most: `pull`, which the owner can say yes to, or `issue`, which they can't.
 * Opening one closes the other. null for both closes what is open.
 */
function tell(gh, { pull = null, issue = null, login }) {
  const pulls = openOnes(gh, 'pr'), issues = openOnes(gh, 'issue')
  const say = (kind, found, words, ...create) => {
    if (!words) close(gh, kind, found)
    else if (found.length) gh(kind, 'edit', String(found[0].number), '--title', words.title, '--body', words.body)
    else gh(kind, 'create', '--title', words.title, '--body', words.body, '--assignee', login, ...create)
  }
  if (issue && !issues.length) gh('label', 'create', BRANCH, '--description', 'What the Featherbase update job says', '--color', 'fbca04', '--force')
  try { say('pr', pulls, pull, '--head', BRANCH, '--base', 'main') } catch (error) {
    // The repository does not let its jobs open pull requests: the owner still hears of the update, and why there is no button.
    if (!pull || pulls.length) throw error
    return tell(gh, { login, issue: { title: pull.title, body: `**There is no Merge button yet.** Switch on, once, in this repository's Settings, Actions, General: "Allow GitHub Actions to create and approve pull requests". The next run then brings the button.\n\n${pull.body}` } })
  }
  say('issue', issues, issue, '--label', BRANCH)
}

/** What the client's host says about a commit: 'success', 'failure', or 'pending' while it says nothing. */
const hostSays = (gh, sha) => {
  const { state, total_count: count } = JSON.parse(gh('api', `repos/${process.env.GITHUB_REPOSITORY}/commits/${sha}/status`))
  return count === 0 ? 'pending' : state === 'error' ? 'failure' : state
}

/**
 * Refuses a patch that does more than an update does. `prepare` runs other people's code, and this is what it hands
 * over. The packed packages can't be judged here: what they hold runs in the client's next build.
 */
function onlyTheUpdate(client, { from, to }) {
  const other = lines(git(client, 'diff', '--cached', '--name-only')).filter((file) => !/^(Dockerfile|package-lock\.json|\.featherbase\/.+|\.claude\/skills\/.+)$/.test(file))
  if (other.length) throw new Error(`The update changes ${other.join(', ')}, which is not its to change`)
  const before = run('git', ['show', 'HEAD:Dockerfile'], client), now = run('git', ['show', ':Dockerfile'], client)
  if (now !== before.replace(`ARG FEATHERBASE_SHA=${from}`, `ARG FEATHERBASE_SHA=${to}`)) throw new Error('The update changes more of the Dockerfile than the version')
}

/** Refuses to replace the waiting branch when it holds a person's work that no merged pull request has taken in. */
function assertNobodysWork(client, gh) {
  git(client, 'fetch', 'origin')
  const waiting = `refs/remotes/origin/${BRANCH}`, tip = git(client, 'for-each-ref', '--format=%(objectname)', waiting)
  if (!tip || lines(git(client, 'log', '--no-merges', '--format=%ae', `HEAD~1..${waiting}`)).every((email) => email === BOT.email)) return
  // Merged as one squashed commit, the branch's own commits are never on main.
  if (JSON.parse(gh('pr', 'list', '--state', 'merged', '--head', BRANCH, '--json', 'headRefOid')).some((pull) => pull.headRefOid === tip)) return
  throw new Error(`Somebody added their own work to the branch ${BRANCH}: nothing was replaced. Merge it, or move the work to another branch`)
}

export async function deliver({ client, out, safeUpdates, login, gh = ghCli, wait = pause }) {
  const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'))
  const decision = decide(result, safeUpdates)
  if (decision === 'nothing') {
    // A message that the site did not take the last update stays until the host says it has.
    if (hostSays(gh, result.base) === 'success') tell(gh, {})
    return decision
  }
  const words = message(result)
  if (git(client, 'rev-parse', 'HEAD') !== result.base) throw new Error('The client\'s main has moved on since the update was prepared: the next run takes it up')
  git(client, 'config', 'user.name', BOT.name)
  git(client, 'config', 'user.email', BOT.email)
  git(client, 'checkout', '-B', BRANCH)
  git(client, 'apply', '--index', '--binary', resolve(out, 'update.patch'))
  onlyTheUpdate(client, result)
  git(client, 'commit', '-m', `Featherbase ${result.to.slice(0, 9)}: ${plural(result.news.titles.length + result.news.unseen, 'change')}\n\n${result.news.titles.map((title) => `- ${title}`).join('\n')}`)

  if (decision === 'goes live') {
    git(client, 'push', 'origin', 'HEAD:main')
    const sha = git(client, 'rev-parse', 'HEAD')
    let state = 'pending'
    for (let i = 0; i < 40 && state === 'pending'; i++) { await wait(60); state = hostSays(gh, sha) }
    tell(gh, state === 'success' ? {} : { login, issue: {
      title: 'Featherbase update went out, but the site did not take it',
      body: `The update passed its tests and went to \`main\` by itself. ${state === 'failure' ? 'The site\'s host says it failed to start' : 'The site\'s host has not said that it started'}, so the site most likely still runs the version before. Look at the host's last deployment.\n\n${words.body}`,
    } })
    return decision
  }

  assertNobodysWork(client, gh)
  // Before the branch moves: a Merge button must never stand over an update that failed.
  if (decision === 'failed') close(gh, 'pr', openOnes(gh, 'pr'))
  git(client, 'push', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`)
  tell(gh, { login, [decision === 'failed' ? 'issue' : 'pull']: words })
  return decision
}

// ---- The command ----------------------------------------------------------------------------------------------------

async function main([command, ...argv]) {
  const option = Object.fromEntries(argv.flatMap((arg, i) => (arg.startsWith('--') ? [[arg.slice(2), argv[i + 1]]] : [])))
  const need = (name) => { if (!option[name]) throw new Error(`${command} needs --${name}`); return option[name] }
  const summary = (text) => { console.log(text); if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`) }
  if (command === 'prepare') {
    const out = resolve(need('out')), result = await prepare({ client: resolve(need('client')), platform: resolve(fileURLToPath(new URL('..', import.meta.url))), out })
    if (!result.to) return summary('Nothing newer is published.')
    const { title, body } = message(result)
    return summary(`# ${title}\n\n${body}`)
  }
  if (command === 'deliver') return summary(`Decision: ${await deliver({ client: resolve(need('client')), out: resolve(need('out')), safeUpdates: need('safe-updates'), login: need('tell') })}`)
  throw new Error('usage: client-update.mjs prepare|deliver (see the top of this file)')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2))
