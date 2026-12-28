// #1887: a client's site is kept on a current Featherbase version. The job runs for real on made-up repositories in a
// temp folder: Featherbase, and Acme's apps with their GitHub remote. Made up here: whether an image is published, the
// packing and the image build (a dry run on a client's repository covers those), and GitHub's own answers.
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, test, vi } from 'vitest'
import { BRANCH, buildSites, deliver, message, pinOf, plainTitle, prepare, whatFailed, type Built } from '../../../tools/client-update.mjs'
import { checkFolder, noteProblem, readNote } from '../../../tools/migration-notes.mjs'
import { scenarioFor } from './scenario'

const scenario = scenarioFor(test, 'client-updates')
// Each night runs git some fifty times: a second when the machine is free, far more when it is busy.
vi.setConfig({ testTimeout: 90_000 })
const temps: string[] = []
afterEach(() => { for (const folder of temps.splice(0)) rmSync(folder, { recursive: true, force: true }) })

const UNDOABLE = '-- Changes: A task can have a colour.\n-- Can be undone: yes. It only adds the colour.\nalter table task add column colour text;\n'
const PRIVATE_NOTES = '-- Changes: Private notes become readable by everyone who can open the record.\n-- Can be undone: no. Which notes were private is not kept.\nalter table comment drop column only_me;\n'
const FAILED: Built = { passed: false, failures: [{ app: 'projects', tests: 155, failed: 12, names: ['a comment is written'] }], tail: '' }

function world() {
  const root = mkdtempSync(join(tmpdir(), 'client-update-'))
  temps.push(root)
  const platform = join(root, 'platform'), remote = join(root, 'acme.git'), client = join(root, 'acme'), out = join(root, 'out')
  const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=Meena', '-c', 'user.email=meena@example.com', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const commit = (cwd: string, files: Record<string, string>, words: string) => {
    for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(cwd, file)), { recursive: true }); writeFileSync(join(cwd, file), text) }
    git(cwd, 'add', '-A'); git(cwd, 'commit', '-qm', words)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  mkdirSync(platform); git(platform, 'init', '-qb', 'main')
  const first = commit(platform, { 'apps/server/src/index.ts': '1' }, 'The first version')
  git(root, 'init', '-qb', 'main', '--bare', remote)
  git(root, 'clone', '-q', remote, client)
  git(client, 'checkout', '-qB', 'main')
  commit(client, { Dockerfile: `# Acme\nARG FEATHERBASE_SHA=${first}\n`, 'package-lock.json': '{}', '.featherbase/kit.tgz': 'packed at the first' }, 'Acme')
  git(client, 'push', '-q', 'origin', 'main')

  const unpublished = new Set<string>()
  const messages: { kind: string; number: number; title: string; body: string; open: boolean; to: string }[] = []
  let host = 'success', pullsAllowed = true, mergedTip = '', failOn = ''
  const gh = (...args: string[]) => {
    const [kind, action, number] = args, value = (name: string) => args[args.indexOf(`--${name}`) + 1]!
    if (kind === 'api') return JSON.stringify({ state: host === 'silent' ? 'pending' : host, total_count: host === 'silent' ? 0 : 1 })
    if (kind === 'label') return ''
    if (action === 'list' && value('state') === 'merged') return JSON.stringify(mergedTip ? [{ headRefOid: mergedTip }] : [])
    if (failOn && action === 'list' && kind === failOn) throw new Error('HTTP 502')
    if (action === 'list') return JSON.stringify(messages.filter((m) => m.open && m.kind === kind).map((m) => ({ number: m.number })))
    const found = messages.find((m) => String(m.number) === number)!
    if (action === 'close') found.open = false
    if (action === 'edit') Object.assign(found, { title: value('title'), body: value('body') })
    if (action === 'create') {
      if (kind === 'pr' && !pullsAllowed) throw new Error('GitHub Actions is not permitted to create or approve pull requests')
      messages.push({ kind: kind!, number: messages.length + 1, title: value('title'), body: value('body'), open: true, to: value('assignee') })
    }
    return ''
  }
  const acmePin = (ref: string) => pinOf(git(remote, 'show', `${ref}:Dockerfile`))
  return {
    first, messages, unpublished, acmePin,
    release: (files: Record<string, string>, words: string) => commit(platform, files, words),
    open: () => messages.filter((m) => m.open),
    hostIs: (state: string) => { host = state },
    gitHubFails: (kind: string) => { failOn = kind },
    /** Someone changes Acme's main by hand: its version, or anything else. */
    ownerCommits(files: Record<string, string>) {
      git(client, 'fetch', '-q', 'origin'); git(client, 'checkout', '-qfB', 'main', 'origin/main')
      commit(client, files, 'By hand'); git(client, 'push', '-q', 'origin', 'main')
    },
    squashMerge: () => { mergedTip = git(remote, 'rev-parse', BRANCH) },
    refusePulls: () => { pullsAllowed = false },
    /** One run: a fresh checkout of Acme's main, as the workflow has it. */
    async night({ safeUpdates = 'go-live', built = { passed: true } as Built, between = () => {}, extra = '' } = {}) {
      git(client, 'fetch', '-q', 'origin'); git(client, 'checkout', '-qfB', 'main', 'origin/main')
      const result = await prepare({
        client, platform, out, tip: 'main', isPublished: (sha) => !unpublished.has(sha), build: () => { if (extra) { writeFileSync(join(client, extra), 'more'); git(client, 'add', extra) } return built },
        pack: (at) => writeFileSync(join(at, '.featherbase/kit.tgz'), Buffer.from([0, 255, messages.length, 1])),
      })
      git(client, 'checkout', '-qf', 'HEAD')
      git(client, 'reset', '-q', '--hard')
      between()
      return { result, decision: await deliver({ client, out, safeUpdates, login: 'meena', gh, wait: async () => {} }) }
    },
    personAddsWork() {
      git(client, 'fetch', '-q', 'origin'); git(client, 'checkout', '-qfB', 'mine', `origin/${BRANCH}`)
      commit(client, { 'projects/fix.ts': 'fixed' }, 'Projects follows the new comments')
      git(client, 'push', '-q', 'origin', `HEAD:${BRANCH}`)
      return git(client, 'rev-parse', 'HEAD')
    },
    branchTip: () => git(remote, 'rev-parse', BRANCH),
  }
}

describe('client-updates', () => {
  scenario('A newer version is found', async (_, step) => {
    const acme = world()
    let published = ''
    await step("Acme's site runs a version from last week")
    await step('two newer versions exist, of which only the older one is published yet', () => {
      published = acme.release({ 'apps/web/src/list.ts': '1' }, 'Merge pull request #7 from feather-tools/list\n\nFind records by their tags (#7)')
      acme.unpublished.add(acme.release({ 'apps/web/src/list.ts': '2' }, 'Later'))
    })
    let run!: Awaited<ReturnType<typeof acme.night>>
    await step('the update runs', async () => { run = await acme.night({ safeUpdates: 'wait' }) })
    await step("Acme's apps are prepared for the published one", () => {
      expect(acme.acmePin(BRANCH)).toBe(published)
      expect(run.result).toMatchObject({ news: { titles: ['Find records by their tags'], unseen: 0 } })
    })
    await step("Acme's site is unchanged", () => expect(acme.acmePin('main')).toBe(acme.first))
  })

  scenario('Nothing is newer', async (_, step) => {
    const acme = world()
    await step("Acme's site runs the newest published version")
    await step('the update runs', async () => { expect((await acme.night()).decision).toBe('nothing') })
    await step('nobody is told anything', () => expect(acme.messages).toEqual([]))
  })

  scenario('A safe update goes live', async (_, step) => {
    const acme = world()
    let to = ''
    await step("Acme's owner chose that safe updates go live by themselves")
    await step('the update adds a column, which can be undone', () => { to = acme.release({ 'apps/server/migrations/0002_colour.sql': UNDOABLE }, 'Colours') })
    await step('its tests pass', async () => { expect((await acme.night()).decision).toBe('goes live') })
    await step('the update goes live', () => expect(acme.acmePin('main')).toBe(to))
    await step('the owner is not asked anything', () => expect(acme.messages).toEqual([]))
  })

  scenario('The owner chose to be asked every time', async (_, step) => {
    const acme = world()
    await step("Acme's owner chose that every update waits")
    await step('the update changes nothing in the database', () => { acme.release({ 'apps/web/src/list.ts': '1' }, 'A list') })
    await step('its tests pass', async () => { await acme.night({ safeUpdates: 'wait' }) })
    await step('the update waits for the owner', () => {
      expect(acme.acmePin('main')).toBe(acme.first)
      expect(acme.open()).toMatchObject([{ kind: 'pr', to: 'meena', title: 'Featherbase update waiting: no database change' }])
    })
  })

  scenario('The owner went back', async (_, step) => {
    const acme = world()
    await step("a safe update of Acme's went live by itself", async () => { acme.release({ 'apps/web/src/list.ts': '1' }, 'A list'); await acme.night() })
    await step("Acme's owner went back to the version before", () => acme.ownerCommits({ Dockerfile: `# Acme\nARG FEATHERBASE_SHA=${acme.first}\n` }))
    await step('the update runs again', async () => { acme.release({ 'apps/web/src/list.ts': '2' }, 'More'); expect((await acme.night()).decision).toBe('waits') })
    await step('the update waits for the owner', () => {
      expect(acme.acmePin('main')).toBe(acme.first)
      expect(acme.open()).toMatchObject([{ kind: 'pr', title: 'Featherbase update waiting: you went back from a newer version' }])
    })
  })

  scenario('The site does not take the update', async (_, step) => {
    const acme = world()
    await step("a safe update of Acme's went live by itself", () => { acme.release({ 'apps/web/src/list.ts': '1' }, 'A list') })
    await step("Acme's site fails to start on it", async () => { acme.hostIs('failure'); expect((await acme.night()).decision).toBe('goes live') })
    await step('the owner is told that the site still runs the version before', async () => {
      expect(acme.open()).toMatchObject([{ kind: 'issue', title: 'Featherbase update went out, but the site did not take it', body: expect.stringContaining('still runs the version before') }])
      // Nothing newer the next night, and the site has still not taken it: the message stays.
      expect((await acme.night()).decision).toBe('nothing')
      expect(acme.open()).toHaveLength(1)
      acme.hostIs('silent')
      await acme.night()
      expect(acme.open()).toHaveLength(1)
      acme.hostIs('success')
      await acme.night()
      expect(acme.open()).toEqual([])
    })
  })

  scenario('Private notes become readable by everyone', async (_, step) => {
    const acme = world()
    await step("Acme's owner chose that safe updates go live by themselves")
    await step("the update makes every private note readable by all, which can't be undone", () => { acme.release({ 'apps/server/migrations/0002_notes.sql': PRIVATE_NOTES }, 'No private notes') })
    await step('its tests pass', async () => { expect((await acme.night()).decision).toBe('waits') })
    await step('the update waits for the owner', () => {
      expect(acme.acmePin('main')).toBe(acme.first)
      expect(acme.open()).toMatchObject([{ kind: 'pr', title: "Featherbase update waiting: 1 change can't be undone" }])
    })
    await step('the message says that private notes become readable, for good', () =>
      expect(acme.open()[0]!.body).toContain("## Can't be undone\n\n- Private notes become readable by everyone who can open the record. Which notes were private is not kept."))
  })

  scenario("A database change that doesn't say", async (_, step) => {
    const acme = world()
    await step('the update has a database change that says nothing about undoing it', () => { acme.release({ 'apps/server/migrations/0002_quiet.sql': 'alter table task add column colour text;\n' }, 'Quiet') })
    await step('its tests pass', async () => { await acme.night() })
    await step("the update waits, and the message counts that change as one that can't be undone", () =>
      expect(acme.open()).toMatchObject([{ kind: 'pr', title: "Featherbase update waiting: 1 change can't be undone", body: expect.stringContaining('`0002_quiet.sql` does not say what it changes') }]))
  })

  scenario("An app's tests fail", async (_, step) => {
    const acme = world()
    await step("Acme's Projects app fails its tests on the newer version", () => { acme.release({ 'apps/web/src/comments.ts': '1' }, 'Comments, rebuilt') })
    await step('the update runs', async () => { expect((await acme.night({ built: FAILED })).decision).toBe('failed') })
    await step('the owner is told that Projects failed', () => expect(acme.open()).toMatchObject([{
      kind: 'issue', to: 'meena', title: 'Featherbase update stopped: Projects fails its tests', body: expect.stringContaining('12 of 155 checks') }]))
    await step('there is nothing to say yes to', () => {
      expect(acme.acmePin('main')).toBe(acme.first)
      expect(acme.messages.filter((m) => m.kind === 'pr')).toEqual([])
    })
  })

  scenario('The next night brings more changes', async (_, step) => {
    const acme = world()
    await step("an update has waited for Acme's owner since yesterday", async () => { acme.release({ 'apps/server/migrations/0002_notes.sql': PRIVATE_NOTES }, 'No private notes'); await acme.night() })
    let to = ''
    await step('a newer version is tried tonight', async () => { to = acme.release({ 'apps/web/src/list.ts': '1' }, 'Tags in the list'); await acme.night() })
    await step('the same message now speaks of the newer version', () => {
      expect(acme.messages).toHaveLength(1)
      expect(acme.open()[0]!.body).toContain('- Tags in the list')
      expect(acme.acmePin(BRANCH)).toBe(to)
    })
  })

  scenario('A failing update is fixed', async (_, step) => {
    const acme = world()
    await step('the owner was told yesterday that the update failed its tests', async () => { acme.release({ 'apps/server/migrations/0002_notes.sql': PRIVATE_NOTES }, 'No private notes'); await acme.night({ built: FAILED }) })
    await step("tonight's newer version passes them and waits", async () => { acme.release({ 'apps/web/src/list.ts': '1' }, 'Fixed'); await acme.night() })
    await step("yesterday's message is closed, and one that can be said yes to is open", () => {
      expect(acme.messages.map((m) => [m.kind, m.open])).toEqual([['issue', false], ['pr', true]])
    })
  })

  scenario('Somebody worked on the waiting update', async (_, step) => {
    const acme = world()
    let theirs = ''
    await step('a person added their own work to the waiting update', async () => { acme.release({ 'apps/web/src/list.ts': '1' }, 'A list'); await acme.night({ safeUpdates: 'wait' }); theirs = acme.personAddsWork() })
    await step('the update runs again', async () => { acme.release({ 'apps/web/src/list.ts': '2' }, 'More'); await expect(acme.night({ safeUpdates: 'wait' })).rejects.toThrow('Somebody added their own work') })
    await step('their work is still there', () => expect(acme.branchTip()).toBe(theirs))
  })

  scenario('A change that says nothing', async (_, step) => {
    let refusal: string | null = null
    await step('a new database change that does not say whether it can be undone')
    await step('it is checked', () => { refusal = noteProblem('0300_colour.sql', 'alter table task add column colour text;') })
    await step('it is refused, and the refusal shows what to write', () => expect(refusal).toMatch(/0300_colour\.sql does not say[\s\S]*-- Can be undone: no\./))
  })

  scenario('A change that removes a column and claims it can be undone', async (_, step) => {
    let refusal: string | null = null
    await step('a new database change that removes a column and says it can be undone')
    await step('it is checked', () => { refusal = noteProblem('0300_notes.sql', PRIVATE_NOTES.replace('undone: no', 'undone: yes')) })
    await step('it is refused', () => expect(refusal).toContain('says it can be undone, but it drops something'))
  })
})

describe('what must not go wrong between two nights', () => {
  const waiting = async () => {
    const acme = world()
    acme.release({ 'apps/server/migrations/0002_notes.sql': PRIVATE_NOTES }, 'No private notes')
    await acme.night()
    expect(acme.open()).toMatchObject([{ kind: 'pr' }])
    return acme
  }
  it('an update that fails takes away yesterday’s Merge button before its branch moves', async () => {
    const acme = await waiting(), was = acme.branchTip()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'Broken')
    acme.gitHubFails('pr')
    await expect(acme.night({ built: FAILED })).rejects.toThrow('502')
    expect(acme.branchTip()).toBe(was)
    acme.gitHubFails('')
    await acme.night({ built: FAILED })
    expect(acme.open()).toMatchObject([{ kind: 'issue' }])
  })
  it('a message left open is closed when somebody moves the site by hand and nothing is newer', async () => {
    const acme = await waiting()
    acme.ownerCommits({ Dockerfile: `# Acme\nARG FEATHERBASE_SHA=${acme.release({ 'apps/web/src/list.ts': '1' }, 'More')}\n` })
    await acme.night()
    expect(acme.open()).toEqual([])
  })
  it('an update that goes live closes the one that waited', async () => {
    const acme = world()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    await acme.night({ safeUpdates: 'wait' })
    expect((await acme.night()).decision).toBe('goes live')
    expect(acme.open()).toEqual([])
  })
  it('a host that never says the site started is told to the owner', async () => {
    const acme = world()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    acme.hostIs('silent')
    await acme.night()
    expect(acme.open()).toMatchObject([{ kind: 'issue', body: expect.stringContaining('has not said that it started') }])
  })
  it('a change to the apps while the update was tested stops it', async () => {
    const acme = world()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    await expect(acme.night({ between: () => acme.ownerCommits({ 'projects/new.ts': '1' }) })).rejects.toThrow('moved on')
    expect(acme.acmePin('main')).toBe(acme.first)
  })
  it('a person’s work that was merged as one squashed commit no longer holds the branch', async () => {
    const acme = await waiting()
    acme.personAddsWork()
    acme.squashMerge()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'More')
    expect((await acme.night()).decision).toBe('waits')
  })
  it('an update that changes anything but the version and the packed files is refused', async () => {
    const acme = world()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    await expect(acme.night({ extra: 'evil.ts' })).rejects.toThrow('The update changes evil.ts')
    expect(acme.acmePin('main')).toBe(acme.first)
  })
})

describe('the image build', () => {
  it('says the update failed when Docker fails, for any one of the sites', () => {
    const root = mkdtempSync(join(tmpdir(), 'client-build-'))
    temps.push(root)
    const files: Record<string, string> = { 'featherbase-repo.json': '{"name":"acme"}', 'sites/one.json': '{}', 'sites/two.json': '{}', 'bin/docker': '#!/bin/sh\ncase "$*" in *acme/two*) echo "== hr, test: FAILED"; exit 1;; esac\n' }
    for (const [file, text] of Object.entries(files)) { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text) }
    chmodSync(join(root, 'bin/docker'), 0o755)
    const path = process.env.PATH
    process.env.PATH = `${join(root, 'bin')}:${path}`
    try {
      expect(buildSites(root, root)).toMatchObject({ passed: false, failures: [{ app: 'hr' }] })
      rmSync(join(root, 'sites/two.json'))
      expect(buildSites(root, root)).toEqual({ passed: true })
    } finally { process.env.PATH = path }
  })
})

describe('the owner is told, whatever GitHub allows', () => {
  it('without the setting that lets a job open pull requests, an issue says how to switch it on', async () => {
    const acme = world()
    acme.refusePulls()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    await acme.night({ safeUpdates: 'wait' })
    expect(acme.open()).toMatchObject([{ kind: 'issue', body: expect.stringContaining('Allow GitHub Actions to create and approve pull requests') }])
  })
  it('an owner’s choice that is neither of the two is refused, and nothing goes out', async () => {
    const acme = world()
    acme.release({ 'apps/web/src/list.ts': '1' }, 'A list')
    await expect(acme.night({ safeUpdates: 'yes' })).rejects.toThrow('safe-updates is "wait" or "go-live"')
    expect(acme.acmePin('main')).toBe(acme.first)
  })
})

describe('the words', () => {
  it('names each failing app once, with its counts and checks, from what the image build prints', () => {
    const log = ['#31 40.1 == hr, test: passed', '#31 40.1 ℹ tests 20', '#31 40.1 ℹ fail 0', '#31 99.0 == projects, check: FAILED', '#31 99.0 ✖ a comment is written (120.5ms)', '#31 99.0 ✔ a task opens (3ms)',
      '#31 99.0 ℹ tests 155', '#31 99.0 ℹ fail 1', '#31 99.0 STOP: projects, check, in 60 seconds.', '#31 ERROR: process "/bin/sh -c node" did not complete', '99.0 ℹ tests 155'].join('\n')
    expect(whatFailed(log).failures).toEqual([{ app: 'projects', tests: 155, failed: 1, names: ['a comment is written'] }])
  })
  it('names the requirements that fail in an app that checks its own', () => {
    const log = ['== projects, check: FAILED', '155 requirements: 143 pass, 12 fail, 0 without a test.', 'STOP, 25:', 'Failed: Task 2.1 a comment is added  (locator.fill: Timeout)', 'Task 2.1 A comment can be added.  -> Core, fails', 'STOP: projects, check, in 572 seconds.'].map((line) => `#21 572.1 ${line}`).join('\n')
    expect(whatFailed(log).failures).toEqual([{ app: 'projects', tests: 155, failed: 12, names: ['A comment can be added.'] }])
  })
  it('a build that fails before any test shows what it said last', () => {
    const built = { passed: false as const, ...whatFailed('#9 1.0 npm error network') }
    expect(message({ from: 'a'.repeat(40), to: 'b'.repeat(40), built, database: [], news: { titles: [], unseen: 1 } })).toMatchObject({
      title: 'Featherbase update stopped: the site could not be built', body: expect.stringContaining('npm error network') })
  })
  it('a title names nobody, and no issue of the client’s by mistake', () => {
    expect(plainTitle('[#1807] Links keep their page (#1682, #1689), as @siraj asked in #12')).toBe('Links keep their page, as @\u200bsiraj asked in feather-tools/featherbase#12')
  })
})

describe('the platform’s own database changes', () => {
  it.each(['drop constraint t_key', 'drop only_me', 'rename colour to shade', 'alter column n type bigint', 'add column n int not null', 'alter column n set not null'])('"yes" is refused for: %s', (sql) =>
    expect(noteProblem('0300_a.sql', `-- Changes: A.\n-- Can be undone: yes. B.\nalter table task ${sql};`)).toContain('says it can be undone'))
  it.each(["add column n int not null default 0", 'add column n text', 'alter column n drop not null'])('"yes" may be true of: %s', (sql) =>
    expect(noteProblem('0300_a.sql', `-- Changes: A.\n-- Can be undone: yes. B.\nalter table task ${sql};`)).toBeNull())
  const folder = join(dirname(fileURLToPath(import.meta.url)), '../migrations')
  it('each new one says what it changes and whether it can be undone', () => {
    const { silent, problems } = checkFolder(folder)
    expect(problems).toEqual([])
    // Files from before the rule. The number only goes down: one more means a new file says nothing.
    expect(silent.length, silent.at(-1)).toBe(72)
  })
  it('a note may run over several lines, in either kind of file', () => {
    expect(readNote('// #1: why\n//\n// Changes: Tags are\n// kept once.\n// Can be undone: no. The version\n// before breaks.\n//\n// More.\nimport x')).toEqual({ changes: 'Tags are kept once.', undo: false, why: 'The version before breaks.' })
    expect(readFileSync(join(folder, '0231_tag.ts'), 'utf8')).toContain('// Can be undone: no.')
  })
})
