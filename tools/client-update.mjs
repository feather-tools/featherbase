#!/usr/bin/env node
/**
 * Brings a client's apps repository to a newer Featherbase version (#1887), and sends what is to go out to the branch
 * its host deploys (#2035). Run by the reusable workflow .github/workflows/client-update.yml, in three jobs:
 *
 *   node tools/client-update.mjs prepare --client <folder> --out <folder>
 *     Picks the newest version whose server image is published, moves the client's pin, repacks the platform's
 *     packages, and builds each site's image, which runs the apps' tests. It needs no secret and changes nothing
 *     outside its folders: what it found is <out>/result.json, <out>/update.patch and <out>/message.md.
 *
 *   node tools/client-update.mjs deliver --client <folder> --out <folder> --ask <always|what-cannot-be-undone|never> --tell <login>
 *       [--branch <main>] [--deploy-branch <branch>] [--checks <workflow file>]
 *     Acts on it: pushes an update that may go by itself to the client's main, or opens or updates the one message its
 *     owner gets. With --deploy-branch, the branch the client's host deploys, it then moves that branch to what is to go
 *     out: the update, or main as it is when the update does not go. It runs no code of the update. It needs GH_TOKEN,
 *     and GITHUB_REPOSITORY, which is the client's.
 *
 *   node tools/client-update.mjs watch --sha <commit> --tell <login> [--deploy-branch <branch>]
 *     Waits for the host's word on a commit that was sent out, and tells the owner when the site did not take it.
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
/** The label of the one issue that says the site did not take what was sent. */
export const DEPLOY_LABEL = 'featherbase-deploy'
const ASK = ['always', 'what-cannot-be-undone', 'never']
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
  const keep = (result) => { writeFileSync(join(out, 'result.json'), `${JSON.stringify(result, null, 2)}\n`); return result }
  let to
  // Not knowing whether something is newer must not hold an app change back: deliver sends main as it is, then fails the run.
  try { to = await newestPublished(platform, from, tip, isPublished) } catch (error) { return keep({ base, from, to: null, trouble: String(error.message ?? error) }) }
  if (!to) return keep({ base, from, to: null })

  console.log(`From ${from} to ${to}`)
  const source = join(out, 'platform')
  git(platform, 'worktree', 'add', '--detach', source, to)
  let built
  try {
    writeFileSync(dockerfile, readFileSync(dockerfile, 'utf8').replace(PIN, `ARG FEATHERBASE_SHA=${to}`))
    // An update that can't be packed is one that failed: the owner is told, and an app change goes out without it.
    try { await pack(client, source, out) } catch (error) { built = { passed: false, failures: [], tail: `The platform's packages could not be packed for this repository.\n${error.message ?? error}` } }
    built ??= await build(client, out)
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
 * 'nothing' | 'failed' | 'waits' | 'goes live'. `ask` is the owner's choice of what waits for them: 'always',
 * 'what-cannot-be-undone' (a live site) or 'never' (a site only for testing). Whatever they chose, an update waits once
 * somebody took one back: until the owner says yes to one again, the job would only bring back what they took out.
 */
export function decide(result, ask) {
  if (!ASK.includes(ask)) throw new Error(`ask is one of ${ASK.join(', ')}, not "${ask}"`)
  if (!result.to) return 'nothing'
  if (!result.built.passed) return 'failed'
  if (ask === 'always' || result.wentBack) return 'waits'
  return ask === 'never' || result.database.every((change) => change.undo) ? 'goes live' : 'waits'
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
  if (built.passed) parts.push('## To say yes', `Press **Merge**. The site updates by itself some minutes later.${forGood.length ? ' Check first that the database can be put back: a backup from today, or a restore to a chosen moment.' : ''} To wait, do nothing: this message is brought up to date with each new version.`)
  else parts.push('## For whoever fixes it', `The update is on the branch \`${BRANCH}\`. The next run replaces it, so work on a branch of your own.`)
  parts.push(`<sub>From [${from.slice(0, 9)}](https://github.com/${PLATFORM}/commit/${from}) to [${to.slice(0, 9)}](https://github.com/${PLATFORM}/commit/${to}).</sub>`)
  return { title, body: parts.join('\n\n') }
}

// ---- Deliver: the only part that changes anything -------------------------------------------------------------------

const ghCli = (...args) => run('gh', args, undefined).trim()
const pause = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000))

const openOnes = (gh, kind, label = BRANCH) => JSON.parse(gh(kind, 'list', '--state', 'open', ...(kind === 'pr' ? ['--head', BRANCH] : ['--label', label]), '--json', 'number'))
const close = (gh, kind, found) => { for (const { number } of found) gh(kind, 'close', String(number), '--comment', 'A newer run replaced this.') }

/**
 * One open message at most: `pull`, which the owner can say yes to, or `issue`, which they can't.
 * Opening one closes the other. null for both closes what is open.
 */
function tell(gh, { pull = null, issue = null, login, base = 'main' }) {
  const pulls = openOnes(gh, 'pr'), issues = openOnes(gh, 'issue')
  const say = (kind, found, words, ...create) => {
    if (!words) close(gh, kind, found)
    else if (found.length) gh(kind, 'edit', String(found[0].number), '--title', words.title, '--body', words.body)
    else gh(kind, 'create', '--title', words.title, '--body', words.body, '--assignee', login, ...create)
  }
  if (issue && !issues.length) gh('label', 'create', BRANCH, '--description', 'What the Featherbase update job says', '--color', 'fbca04', '--force')
  try { say('pr', pulls, pull, '--head', BRANCH, '--base', base) } catch (error) {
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

/**
 * Moves the branch the client's host deploys to `sha`, forward only. True when it moved. A deploy branch that holds
 * something main does not is left alone: the job would have to throw a person's work away to go on.
 */
function sendOut(client, deployBranch, sha, { onlyLook = false } = {}) {
  const now = lines(git(client, 'ls-remote', 'origin', `refs/heads/${deployBranch}`))[0]?.split('\t')[0]
  if (now === sha) return false
  if (now) {
    git(client, 'fetch', '--quiet', 'origin', `refs/heads/${deployBranch}`)
    if (spawnSync('git', ['merge-base', '--is-ancestor', now, sha], { cwd: client, stdio: 'ignore' }).status !== 0) {
      throw new Error(`The deploy branch ${deployBranch} holds ${now.slice(0, 9)}, which is not part of what would go out: nothing was sent. Merge it, or move the branch back to a commit that is`)
    }
  }
  if (onlyLook) return false
  git(client, 'push', 'origin', `${sha}:refs/heads/${deployBranch}`)
  return true
}

/** The one issue that says the site did not take what was sent: opened or brought up to date with `words`, closed with none. */
function tellOfDeploy(gh, login, words = null) {
  const found = openOnes(gh, 'issue', DEPLOY_LABEL)
  if (!words) return close(gh, 'issue', found)
  if (found.length) return gh('issue', 'edit', String(found[0].number), '--title', words.title, '--body', words.body)
  gh('label', 'create', DEPLOY_LABEL, '--description', 'The site did not take what was sent to it', '--color', 'd93f0b', '--force')
  gh('issue', 'create', '--title', words.title, '--body', words.body, '--assignee', login, '--label', DEPLOY_LABEL)
}

/**
 * { decision, sent }. `decision` is decide()'s, or 'main moved on' when the client's main is no longer what was
 * prepared: the run of that newer merge takes everything up, so this one sends nothing. `sent` is the commit the host
 * now builds, for watch(); null when nothing new went to it.
 */
export async function deliver({ client, out, ask, login, branch = 'main', deployBranch = '', checks = '', gh = ghCli }) {
  const result = JSON.parse(readFileSync(join(out, 'result.json'), 'utf8'))
  const decision = decide(result, ask)
  if (git(client, 'rev-parse', 'HEAD') !== result.base) return { decision: 'main moved on', sent: null }
  /** What the host gets when the update does not go: the client's main as it is. */
  const asItIs = () => (deployBranch && sendOut(client, deployBranch, result.base) ? result.base : null)
  if (decision === 'nothing') {
    const sent = asItIs()
    if (result.trouble) throw Object.assign(new Error(`Whether a newer version is published could not be found out: ${result.trouble}`), { sent })
    // A message that the site did not take the last update stays until the host says it has.
    if (!sent && hostSays(gh, result.base) === 'success') { tell(gh, {}); tellOfDeploy(gh, login) }
    return { decision, sent }
  }
  // An update that does not go never holds an app change: main goes out as it is before anything else can fail.
  const sent = decision === 'goes live' ? null : asItIs()
  try { return await update() } catch (error) { throw Object.assign(error, { sent: error.sent ?? sent }) }

  async function update() {
  const words = message(result)
  git(client, 'config', 'user.name', BOT.name)
  git(client, 'config', 'user.email', BOT.email)
  git(client, 'checkout', '-B', BRANCH)
  git(client, 'apply', '--index', '--binary', resolve(out, 'update.patch'))
  onlyTheUpdate(client, result)
  git(client, 'commit', '-m', `Featherbase ${result.to.slice(0, 9)}: ${plural(result.news.titles.length + result.news.unseen, 'change')}\n\n${result.news.titles.map((title) => `- ${title}`).join('\n')}`)

  if (decision === 'goes live') {
    const sha = git(client, 'rev-parse', 'HEAD')
    // The deploy branch is looked at before main moves: an update on main that can't be sent out helps nobody.
    if (deployBranch) sendOut(client, deployBranch, result.base, { onlyLook: true })
    git(client, 'push', 'origin', `HEAD:refs/heads/${branch}`)
    if (deployBranch) sendOut(client, deployBranch, sha)
    try { return afterItWent() } catch (error) { throw Object.assign(error, { sent: sha }) }
    function afterItWent() {
    tell(gh, {})
    // A push by a job starts no workflow, so the client's own checks are asked for. Last, and never in the way.
    if (checks) try { gh('workflow', 'run', checks, '--ref', branch) } catch (error) { console.log(`The checks ${checks} could not be started: ${error.message}`) }
    return { decision, sent: sha }
    }
  }

  assertNobodysWork(client, gh)
  // Before the branch moves: a Merge button must never stand over an update that failed.
  if (decision === 'failed') close(gh, 'pr', openOnes(gh, 'pr'))
  git(client, 'push', '--force', 'origin', `HEAD:refs/heads/${BRANCH}`)
  tell(gh, { login, base: branch, [decision === 'failed' ? 'issue' : 'pull']: words })
  return { decision, sent }
  }
}

/**
 * Waits for the host's word on a commit that was sent out: 'success', 'failure' or 'pending', and the owner is told of
 * the last two. 'replaced' when a newer commit went to the deploy branch meanwhile and the host said nothing good of
 * this one: a host drops a build it no longer needs, and the newer commit has a watch of its own.
 */
export async function watch({ sha, login, deployBranch = '', gh = ghCli, wait = pause, minutes = 25 }) {
  let state = 'pending'
  const replaced = () => deployBranch && JSON.parse(gh('api', `repos/${process.env.GITHUB_REPOSITORY}/git/ref/heads/${deployBranch}`)).object.sha !== sha
  for (let i = 0; i < minutes && state === 'pending'; i++) { await wait(60); state = hostSays(gh, sha); if (state === 'pending' && replaced()) return 'replaced' }
  if (state !== 'success' && replaced()) return 'replaced'
  tellOfDeploy(gh, login, state === 'success' ? null : {
    title: 'The site did not take what was sent to it',
    body: `${sha.slice(0, 9)} was sent out. ${state === 'failure' ? 'The site\'s host says it failed to build or start' : `The site's host has not said in ${minutes} minutes that it started`}, so the site most likely still runs the version before. Look at the host's last deployment.\n\nThis closes by itself when the site takes a later one.`,
  })
  return state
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
  if (command === 'deliver') {
    const wasSent = (sent) => { if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `sent=${sent ?? ''}\n`) }
    // What went to the host is watched also when the run fails after sending it.
    const { decision, sent } = await deliver({ client: resolve(need('client')), out: resolve(need('out')), ask: need('ask'), login: need('tell'), branch: option.branch || 'main', deployBranch: option['deploy-branch'] ?? '', checks: option.checks ?? '' })
      .catch((error) => { wasSent(error.sent); throw error })
    wasSent(sent)
    return summary(`Decision: ${decision}. ${sent ? `Sent to the host: ${sent}` : 'Nothing new went to the host.'}`)
  }
  if (command === 'watch') {
    const state = await watch({ sha: need('sha'), login: need('tell'), deployBranch: option['deploy-branch'] ?? '' })
    return summary(state === 'success' ? 'The site took it.' : state === 'replaced' ? 'A newer commit was sent meanwhile: its own run watches it.' : 'The site did not take it: its owner is told.')
  }
  throw new Error('usage: client-update.mjs prepare|deliver|watch (see the top of this file)')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main(process.argv.slice(2))
