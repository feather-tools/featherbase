// `featherbase validate` (#1537; spec running-an-instance): apps and
// instances are checked from their files alone, with the reader install uses.
// Every test works on a copy of the made-up repository in
// test-apps/fixtures/validate. No test here touches the database.
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'
import { exportedNames } from '../src/package-imports'
import { formatReport, validate } from '../src/validate'
import { main } from '../src/validate-cli'
import { runMain } from './command-io'

const fixture = join(dirname(fileURLToPath(import.meta.url)), '../../../test-apps/fixtures/validate')
const made: string[] = []
afterAll(() => { for (const folder of made) rmSync(folder, { recursive: true, force: true }) })

type Json = Record<string, any>
/** A copy of the made-up repository, with `change` applied to its files. */
function repo(change: (edit: (file: string, fn: (json: Json) => void) => void) => void = () => {}) {
  const root = mkdtempSync(join(tmpdir(), 'featherbase-validate-'))
  made.push(root)
  cpSync(fixture, root, { recursive: true })
  const edit = (file: string, fn: (json: Json) => void) => {
    const json = JSON.parse(readFileSync(join(root, file), 'utf8'))
    fn(json)
    writeFileSync(join(root, file), JSON.stringify(json, null, 2))
  }
  change(edit)
  return { root, edit }
}
const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' })
function committed(change?: Parameters<typeof repo>[0]) {
  const made = repo(change)
  git(made.root, 'init', '-q', '-b', 'main')
  git(made.root, 'add', '-A')
  git(made.root, 'commit', '-q', '-m', 'start')
  return made
}
const SHELF = 'apps/shelf/featherbase.json'
const messages = (list: { message: string }[]) => list.map((entry) => entry.message).join('\n')

describe('what it finds and checks', () => {
  test('a valid repository: every app and instance is found, and nothing is wrong', async () => {
    const { root } = repo()
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(true)
    expect(report.errors).toEqual([])
    expect(report.apps.map((app) => [app.name, app.version, app.path, app.steps])).toEqual([
      ['shelf', '0.2.0', 'apps/shelf', 1],
      ['stock', '0.1.0', 'apps/stock', 0],
    ])
    expect(report.instances).toEqual([{ path: 'sites/main.json', apps: ['shelf', 'stock'], environments: ['local', 'production'] }])
    expect(report.needsOwner).toBeNull()
  })

  test('a manifest the install reader refuses is an error naming its folder', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.colour = 'plum' }))
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(false)
    expect(report.errors).toEqual([expect.objectContaining({ where: 'apps/shelf', message: expect.stringContaining('colour') })])
    // The other app is still checked and reported.
    expect(report.apps.map((app) => app.name)).toEqual(['stock'])
  })

  test('an app may name the ticket icon for itself and for a sidebar row (#1775)', async () => {
    const { root } = repo((edit) => edit(SHELF, (json) => {
      json.icon = 'ticket'
      json.sidebar = { version: 1, sections: [{ id: 'views', items: [{ label: 'All Tickets', address: '#all', icon: 'ticket' }] }] }
    }))
    expect(messages((await validate({ paths: [root] })).errors)).toBe('')
  })

  test('an upgrade chain that does not replay to the declaration is an error', async () => {
    // The step adds the column labelled Site; the declaration now says otherwise.
    const { root } = repo((edit) => edit(SHELF, (m) => { m.tables[0].columns[3].label = 'Place' }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([{ where: 'apps/shelf', message: 'step add_site: addColumn shelf.item.site does not match column 4 as declared after it' }])
  })

  test('a version no step reaches is an error', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.version = '0.3.0' }))
    const report = await validate({ paths: [root] })
    expect(messages(report.errors)).toContain('Migration history does not reach the app\'s version')
  })

  test('only the folders under the given paths are checked', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.colour = 'plum' }))
    const report = await validate({ paths: [join(root, 'apps/stock')] })
    expect(report.ok).toBe(true)
    expect(report.apps.map((app) => app.name)).toEqual(['stock'])
  })
})

describe('instances', () => {
  test('an app the instance lists that is not there is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages.push('apps/ghost') }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([expect.objectContaining({ where: 'sites/main.json', message: expect.stringContaining('apps/ghost') })])
  })

  test('a site names its own packages by their folder in the repository, the one holding sites/', async () => {
    const { root } = repo()
    expect(JSON.parse(readFileSync(join(root, 'sites/main.json'), 'utf8')).packages).toEqual(['apps/shelf', 'apps/stock'])
    // Checked from inside, or the site file alone: the entries are still read from the repository's root.
    for (const path of [join(root, 'sites'), join(root, 'sites/main.json')]) {
      const report = await validate({ paths: [path] })
      expect(report.errors).toEqual([])
      expect(report.instances[0].apps).toEqual(['shelf', 'stock'])
    }
  })

  test('a repository still in the layout before one file per site is an error saying what to change', async () => {
    const { root } = repo()
    mkdirSync(join(root, 'instances/main'), { recursive: true })
    writeFileSync(join(root, 'instances/main/instance.json'), JSON.stringify({ apps: ['apps/shelf'] }))
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(false)
    expect(report.errors).toEqual([{ where: '.', message: expect.stringMatching(/keeps its sites the way it did before: a folder each under instances\/ \(main\)\. A site is now one file, sites\/<site>\.json/) }])
  })

  test('platform:<path> names an app of the platform\'s source', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages = ['apps/shelf', 'apps/stock', 'platform:example-apps/tickets'] }))
    const report = await validate({ paths: [join(root, 'sites')] })
    expect(report.errors).toEqual([])
    expect(report.instances[0].apps).toEqual(['shelf', 'stock', 'tickets'])
  })

  test('the older form, an app\'s place in a platform checkout, is an error saying what to write', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages = ['client-apps/made_up/apps/shelf', 'example-apps/tickets'] }))
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(false)
    expect(report.errors.map((e) => e.message.replace(/ \(looked in [^)]*\)/, ''))).toEqual([
      'lists client-apps/made_up/apps/shelf, which has no featherbase.json. A folder of the repository is named from its root: write "apps/shelf"',
      'lists example-apps/tickets, which has no featherbase.json. The platform has it: write "platform:example-apps/tickets"',
    ])
  })

  test('a repository of its own must name itself, with a safe name', async () => {
    const missing = repo()
    rmSync(join(missing.root, 'featherbase-repo.json'))
    const report = await validate({ paths: [missing.root] })
    expect(report.errors).toEqual([{ where: 'sites/main.json', message: expect.stringMatching(/has no featherbase-repo.json\. Add one at its root naming the repository, as in \{ "name": "featherbase_validate_\w+" \}$/) }])
    // Checked from inside, the repository is still the folder holding sites/.
    expect(messages((await validate({ paths: [join(missing.root, 'sites')] })).errors)).toContain(`${missing.root} has no featherbase-repo.json`)
    const unsafe = repo((edit) => edit('featherbase-repo.json', (r) => { r.name = 'Made Up' }))
    expect(messages((await validate({ paths: [unsafe.root] })).errors)).toContain('names the repository "Made Up". A name is lowercase letters, digits and _, starting with a letter, at most 40 long')
  })

  test('an entry that names nothing it may is an error saying why', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => {
      i.packages = ['apps/shelf', '/srv/apps/stock', '../elsewhere/stock', 'platform:example-apps/missing', 'sites']
    }))
    const report = await validate({ paths: [root] })
    expect(report.errors.map((e) => [e.where, e.message.replace(/ \(.*$/, '').replace(/\. .*$/, '')])).toEqual([
      ['sites/main.json', 'lists /srv/apps/stock, which is an absolute path'],
      ['sites/main.json', 'lists ../elsewhere/stock, which leaves the repository\'s folder'],
      ['sites/main.json', 'lists platform:example-apps/missing, which is not an app of the platform'],
      ['sites/main.json', 'lists sites, which has no featherbase.json'],
    ])
  })

  test('a settings file the platform would refuse is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => { s.surprise = true }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([{ where: 'sites/main.json', message: 'has "surprise", which a site file does not hold. It holds "packages", "settings", "environments", "madeUpData"' }])
  })

  test('a settings table that is not a managed one is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => { s.settings['Made Up Table'] = [] }))
    const report = await validate({ paths: [root] })
    expect(messages(report.errors)).toContain('Made Up Table')
  })

  test('a managed table given the wrong shape is an error naming its environment', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => { s.environments.production.settings['Sign In Method'] = {} }))
    const report = await validate({ paths: [root] })
    expect(messages(report.errors)).toContain('production: Sign In Method takes a list of rows, each with a row_id')
  })

  test('settings of the wrong kind are an error saying where', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => { s.settings = ['Sign In Method'] }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([{ where: 'sites/main.json', message: expect.stringMatching(/^The settings file is malformed: settings /) }])
  })

  test('two sites of one repository are both checked, and its missing name is reported once', async () => {
    const { root } = repo()
    cpSync(join(root, 'sites/main.json'), join(root, 'sites/second.json'))
    rmSync(join(root, 'featherbase-repo.json'))
    const report = await validate({ paths: [root] })
    expect(report.instances.map((site) => site.path)).toEqual(['sites/main.json', 'sites/second.json'])
    expect(report.errors).toEqual([{ where: 'sites/main.json', message: expect.stringContaining('has no featherbase-repo.json') }])
  })

  test('a site file that is not JSON is an error under the file', async () => {
    const { root } = repo()
    writeFileSync(join(root, 'sites/main.json'), '{ "packages": [')
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([{ where: 'sites/main.json', message: expect.stringMatching(/^is not valid JSON: /) }])
  })

  test('a path that is not there is an error', async () => {
    const { root } = repo()
    const report = await validate({ paths: [join(root, 'nowhere')], cwd: root })
    expect(report.errors).toEqual([{ where: 'nowhere', message: 'No such folder' }])
  })

  test('a site that lists no apps is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages = [] }))
    const report = await validate({ paths: [root] })
    expect(report.errors[0]).toEqual({ where: 'sites/main.json', message: 'lists no apps in its "packages"' })
  })

  test('a link to a Table no app declares, in an override or a sign-in roster, is listed', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => {
      s.settings['Metadata Override'][0].table_name = 'Person'
      s.settings['Sign In Method'][0].settings = { roster: { table: 'Employee' } }
    }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([])
    expect(messages(report.listed)).toContain('links Employee, Person: declared by none of its apps')
  })

  test('a settings file that names no environments is listed, not refused', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => { delete s.environments }))
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(true)
    expect(report.instances[0].environments).toEqual([])
    expect(messages(report.listed)).toContain('names no environments')
  })

  test('a Table the settings link that none of the instance\'s apps declares is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (s) => {
      s.settings['Metadata Override'][0].table_name = 'shelf.nothing'
      s.environments.production.settings['Metadata Override'] = [{ row_id: 'x', table_name: 'stock.gone', property: 'label', value: 'X' }]
    }))
    const report = await validate({ paths: [root] })
    expect(messages(report.errors)).toContain('shelf.nothing')
    expect(messages(report.errors)).toContain('stock.gone')
  })

  test('an app\'s Table linked by an instance that does not list the app is an error', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages = ['apps/stock'] }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([expect.objectContaining({ where: 'sites/main.json', message: expect.stringContaining('shelf.item') })])
  })
})

describe('references between apps', () => {
  test('a Reference to a Table its app does not declare is an error', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.tables[0].columns[2].reference_table = 'stock.nowhere' }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([expect.objectContaining({ where: 'apps/shelf', message: expect.stringContaining('stock.nowhere') })])
  })

  // #2001: a Lookup or a Count names a column, which only the Table's own files know.
  const STOCK = 'apps/stock/featherbase.json'
  const workedOut = (columns: Json[]) => repo((edit) => edit(STOCK, (m) => {
    m.tables[0].columns.push({ column_name: 'site', column_type: 'Reference', reference_table: 'Site' }, ...columns)
  }))
  test('a Lookup and a Count that name what the apps declare are no error', async () => {
    const { root } = workedOut([
      { column_name: 'site_name', column_type: 'Lookup', lookup_reference: 'site', lookup_column: 'site_name' },
      { column_name: 'items', column_type: 'Count', count_table: 'shelf.item', count_reference: 'bin', count_filters: [['sku', 'is not blank', null]] }])
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([])
  })

  test('a Lookup of a column its Table does not have is an error, in its own app or another', async () => {
    const own = await validate({ paths: [workedOut([{ column_name: 'town', column_type: 'Lookup', lookup_reference: 'site', lookup_column: 'town' }]).root] })
    expect(own.errors).toEqual([expect.objectContaining({ where: 'apps/stock', message: expect.stringContaining('Site has no column town') })])
    const { root } = repo((edit) => edit(SHELF, (m) => {
      m.tables[0].columns.push({ column_name: 'bin_colour', column_type: 'Lookup', lookup_reference: 'bin', lookup_column: 'colour' })
      m.version = '0.3.0'
      m.migrations.push({ id: 'add_bin_colour', fromVersion: '0.2.0', toVersion: '0.3.0', operations: [{ kind: 'addColumn', table: 'shelf.item', column: m.tables[0].columns.at(-1) }] })
    }))
    const other = await validate({ paths: [root] })
    expect(other.errors).toEqual([expect.objectContaining({ where: 'apps/shelf', message: expect.stringContaining('stock.bin has no column colour') })])
  })

  test('a Count through a column that is no Reference to its Table, or of a Table its app does not declare, is an error', async () => {
    const wrong = await validate({ paths: [workedOut([{ column_name: 'items', column_type: 'Count', count_table: 'shelf.item', count_reference: 'sku' }]).root] })
    expect(wrong.errors).toEqual([expect.objectContaining({ where: 'apps/stock', message: expect.stringContaining('sku of shelf.item is not a Reference to stock.bin') })])
    const misfit = await validate({ paths: [workedOut([{ column_name: 'items', column_type: 'Count', count_table: 'shelf.item', count_reference: 'bin', count_filters: [['sku', 'in', 'A-1']] }]).root] })
    expect(misfit.errors).toEqual([expect.objectContaining({ where: 'apps/stock', message: expect.stringContaining('in takes a list of values') })])
    const missing = await validate({ paths: [workedOut([{ column_name: 'crates', column_type: 'Count', count_table: 'shelf.crate', count_reference: 'bin' }]).root] })
    expect(missing.errors).toEqual([expect.objectContaining({ where: 'apps/stock', message: expect.stringContaining('shelf.crate does not exist') })])
  })

  test('a grant and a glossary link on another app\'s missing Table are errors', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => {
      m.permissions[2].table = 'stock.shed'
      m.glossary.terms[0].describes[0].table = 'stock.shed'
    }))
    const report = await validate({ paths: [root] })
    expect(report.errors.filter((e) => e.message.includes('stock.shed'))).toHaveLength(2)
  })

  test('an app\'s read-only copy is one of its Tables: a grant on it is no error', async () => {
    const { root } = repo((edit) => {
      edit('apps/stock/featherbase.json', (m) => {
        m.datasets = [{ name: 'count', source: 'warehouse', query: 'select bin, counted from counts', keys: ['bin'], rowKey: ['bin'], unscoped: true,
          columns: [{ name: 'bin', type: 'text' }, { name: 'counted', type: 'integer' }] }]
      })
      edit(SHELF, (m) => { m.permissions.push({ table: 'stock.count', role: 'Shelf Clerk', operations: { read: '*' } }) })
    })
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([])
  })

  test('what cannot be known from the files is listed, not refused', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.tables[0].columns[2].reference_table = 'faraway.bin' }))
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(true)
    const listed = messages(report.listed)
    // A role no app here declares, an app that is not here, a Table that is the platform's or the instance's own.
    expect(listed).toContain('Night Auditor')
    expect(listed).toContain('faraway.bin')
    expect(listed).toContain('Person')
    // A plain-named Table another app declares (#1524) is known.
    expect(listed).not.toContain('Site')
  })
})

describe('what loading an app checks of its declaration alone', () => {
  // ADR 0037: a record page may be for another package's Table; only a page on another site is an error.
  test('a record page for a Table that is not the app\'s own is fine; one on another site is an error', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.recordPages = { 'stock.bin': '/shelf/?item={row}' } }))
    expect((await validate({ paths: [root] })).errors).toEqual([])
    const { root: elsewhere } = repo((edit) => edit(SHELF, (m) => { m.recordPages = { 'stock.bin': '//elsewhere.example/{row}' } }))
    expect((await validate({ paths: [elsewhere] })).errors).toEqual([{ where: 'apps/shelf', message: "The app's record page for stock.bin is //elsewhere.example/{row}, which is not a page of this site" }])
  })

  test('an org chart role that is not the app\'s own is an error', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.orgChartRoles = ['Stock Keeper'] }))
    const report = await validate({ paths: [root] })
    expect(report.errors).toEqual([{ where: 'apps/shelf', message: "orgChartRoles names Stock Keeper, which is not one of the app's own roles" }])
  })
})

describe('where no history is at hand: measured from each app as it was', () => {
  test('an installed app is compared with what is installed; one that is not is a new app', async () => {
    const { root } = repo()
    const shelf = JSON.parse(readFileSync(join(root, SHELF), 'utf8'))
    shelf.permissions.pop()
    const report = await validate({
      paths: [root],
      earlier: { label: 'what is installed', manifest: (app) => (app === 'shelf' ? shelf : undefined) },
    })
    expect(report.since).toBe('what is installed')
    expect(report.needsOwner).toEqual([
      expect.objectContaining({ kind: 'grant', app: 'shelf', change: 'added', role: 'Shelf Clerk', table: 'stock.bin' }),
      expect.objectContaining({ kind: 'new-app', app: 'stock', role: 'Stock Keeper' }),
    ])
  })

  test('an image holds its apps where it built them: the instance takes those folders', async () => {
    const { root } = repo((edit) => edit('sites/main.json', (i) => { i.packages = ['client-apps/elsewhere/one', 'client-apps/elsewhere/two'] }))
    const report = await validate({ paths: [join(root, 'sites/main.json')], instanceApps: [join(root, 'apps/shelf'), join(root, 'apps/stock')] })
    expect(report.errors).toEqual([])
    expect(report.instances[0].apps).toEqual(['shelf', 'stock'])
  })
})

describe('what needs an owner, since a commit', () => {
  test('nothing changed: nothing needs an owner', async () => {
    const { root } = committed()
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.needsOwner).toEqual([])
  })

  test('an added, a changed and a removed grant are each listed', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => {
      m.permissions[0].operations.delete = true
      m.permissions.splice(1, 1)
      m.permissions.push({ table: 'shelf.item', role: 'Stock Keeper', operations: { read: '*' } })
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.ok).toBe(true)
    expect(report.needsOwner).toEqual([
      expect.objectContaining({ kind: 'grant', app: 'shelf', change: 'changed', message: expect.stringContaining('Shelf Clerk') }),
      expect.objectContaining({ kind: 'grant', app: 'shelf', change: 'added', message: expect.stringContaining('Stock Keeper') }),
      expect.objectContaining({ kind: 'grant', app: 'shelf', change: 'removed', message: expect.stringContaining('Night Auditor') }),
    ])
  })

  test('of two grants a role holds on one Table, only the one that changed is listed', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => {
      const grant = m.permissions.shift()
      m.permissions.unshift(
        { table: grant.table, role: grant.role, scope_mode: 'creator', operations: { delete: true } },
        { table: grant.table, role: grant.role, scope_mode: 'creator', operations: { read: '*' } },
      )
    })
    git(root, 'commit', '-q', '-a', '-m', 'two grants')
    edit(SHELF, (m) => { m.permissions[1].operations.update = '*' })
    const { needsOwner } = await validate({ paths: [root], since: 'HEAD' })
    expect(needsOwner).toEqual([expect.objectContaining({ kind: 'grant', change: 'changed', message: expect.stringContaining('update') })])
  })

  test('a new step that drops a column, drops a Table or alters destructively is listed; an old one is not', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => { m.version = '0.3.0' })
    edit(SHELF, (m) => {
      const [sku] = m.tables[0].columns.splice(1, 1)
      m.migrations.push({ id: 'drop_sku', fromVersion: '0.2.0', toVersion: '0.3.0', operations: [
        { kind: 'dropColumn', table: 'shelf.item', position: 2, column: sku, destructive: true },
        { kind: 'alterColumn', table: 'shelf.item', column: 'title', from: { label: 'Title' }, to: { label: 'Name' } },
      ] })
      m.tables[0].columns[0].label = 'Name'
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    expect(report.needsOwner).toEqual([
      expect.objectContaining({ kind: 'destructive', app: 'shelf', step: 'drop_sku', message: expect.stringContaining('shelf.item.sku') }),
    ])
  })

  test('a new step that drops a Table, or alters a column destructively, is listed', async () => {
    const note = { name: 'shelf.note', label: 'Note', id_pattern: 'prompt', columns: [{ column_name: 'body', label: 'Body', column_type: 'Data' }] }
    const { root, edit } = committed((change) => change(SHELF, (m) => { m.tables.push(note); m.tables[0].columns[1] = { ...m.tables[0].columns[1], column_type: 'Choice', choices: 'A\nB\nC' } }))
    edit(SHELF, (m) => { m.version = '0.3.0' })
    edit(SHELF, (m) => {
      m.tables.pop()
      m.tables[0].columns[1].choices = 'A\nB'
      m.migrations.push({ id: 'tidy', fromVersion: '0.2.0', toVersion: '0.3.0', operations: [
        { kind: 'dropTable', table: note, destructive: true },
        { kind: 'alterColumn', table: 'shelf.item', column: 'sku', destructive: true, from: { choices: 'A\nB\nC' }, to: { choices: 'A\nB' } },
      ] })
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    expect(report.needsOwner!.map((item) => item.message)).toEqual([
      expect.stringContaining('drops the Table shelf.note and its rows'),
      expect.stringContaining('alters shelf.item.sku destructively'),
    ])
  })

  test('a commit with no ancestor in common is compared as it stands', async () => {
    const { root, edit } = committed()
    git(root, 'checkout', '-q', '--orphan', 'apart')
    edit(SHELF, (m) => { m.permissions.pop() })
    git(root, 'add', '-A')
    git(root, 'commit', '-q', '-m', 'apart')
    git(root, 'checkout', '-q', 'main')
    const report = await validate({ paths: [root], since: 'apart' })
    expect(messages(report.needsOwner!)).toContain('stock.bin')
  })

  test('an earlier manifest the platform no longer reads is still compared', async () => {
    const { root, edit } = committed((change) => change(SHELF, (m) => { m.roles = 'Shelf Clerk' }))
    edit(SHELF, (m) => { m.roles = ['Shelf Clerk'] })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    expect(report.needsOwner).toEqual([expect.objectContaining({ kind: 'access', app: 'shelf', message: expect.stringContaining('roles') })])
  })

  test('an earlier manifest that states its version is read as today\'s reader reads it, an older grant form included', async () => {
    const { root, edit } = committed((change) => change(SHELF, (m) => {
      const { table, role } = m.permissions[0]
      m.permissions[0] = { table, role, can_read: true }
    }))
    edit(SHELF, (m) => {
      const { table, role } = m.permissions[0]
      m.permissions[0] = { table, role, operations: { read: '@basic' } }
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    expect(report.needsOwner).toEqual([])
  })

  test('a folder that is in no repository cannot say what changed: an error, once', async () => {
    const { root } = repo()
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([expect.objectContaining({ message: expect.stringContaining('--since HEAD: not a commit of this repository') })])
  })

  test('a new step that changes who may reach a Table is listed', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => { m.version = '0.3.0' })
    edit(SHELF, (m) => {
      m.migrations.push({ id: 'item_decides_scope', fromVersion: '0.2.0', toVersion: '0.3.0', operations: [{ kind: 'markDecidesScope', table: 'shelf.item' }] })
      m.tables[0].decides_scope = true
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    expect(report.needsOwner).toEqual([expect.objectContaining({ kind: 'access', app: 'shelf', message: expect.stringContaining('changes who may reach shelf.item (markDecidesScope)') })])
  })

  test('other declarations of who may see or do what are listed by their key', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => { m.roles.push('Shelf Lead') })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.needsOwner).toEqual([expect.objectContaining({ kind: 'access', app: 'shelf', message: expect.stringContaining('roles') })])
  })

  test('an app that is new since the commit has its grants summed up by role and operation', async () => {
    const { root, edit } = committed()
    cpSync(join(root, 'apps/stock'), join(root, 'apps/store'), { recursive: true })
    const made = JSON.parse(readFileSync(join(root, 'apps/store/featherbase.json'), 'utf8'))
    const renamed = JSON.parse(JSON.stringify(made).replaceAll('stock', 'store').replaceAll('Stock', 'Store'))
    renamed.tables = renamed.tables.filter((t: Json) => t.name !== 'Site')
    writeFileSync(join(root, 'apps/store/featherbase.json'), JSON.stringify(renamed))
    edit('apps/store/featherbase.json', (m) => {
      for (const name of ['aisle', 'shelf', 'rack', 'bay']) {
        m.tables.push({ name: `store.${name}`, label: name, id_pattern: 'prompt', columns: [{ column_name: 'title', label: 'Title', column_type: 'Data' }] })
        m.permissions.push({ table: `store.${name}`, role: 'Store Keeper', operations: { read: '*' } })
      }
    })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.errors).toEqual([])
    // Five grants, two lines: what the role may do, and on how many Tables.
    expect(report.needsOwner).toEqual([
      { kind: 'new-app', app: 'store', where: 'apps/store', role: 'Store Keeper', operations: 'read, create, update', tables: ['store.bin'],
        message: 'new app: Store Keeper may read, create, update on store.bin' },
      { kind: 'new-app', app: 'store', where: 'apps/store', role: 'Store Keeper', operations: 'read', tables: ['store.aisle', 'store.shelf', 'store.rack', 'store.bay'],
        message: 'new app: Store Keeper may read on 4 Tables (store.aisle, store.shelf, store.rack, …)' },
    ])
  })

  test('a changed way of signing in on an instance is listed', async () => {
    const { root, edit } = committed()
    edit('sites/main.json', (s) => { s.settings['Sign In Method'][0].enabled = false })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.needsOwner).toEqual([expect.objectContaining({ kind: 'sign-in', instance: 'sites/main.json' })])
  })

  test('a commit that is not there is an error, not an empty list', async () => {
    const { root } = committed()
    const report = await validate({ paths: [root], since: 'no-such-ref' })
    expect(report.ok).toBe(false)
    expect(messages(report.errors)).toContain('no-such-ref')
  })
})

describe('the report people read', () => {
  test('it names each app, each instance, what is listed, what needs an owner and the result', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => { m.permissions.push({ table: 'shelf.item', role: 'Stock Keeper', operations: { read: '*' } }) })
    const text = formatReport(await validate({ paths: [root], since: 'HEAD' }))
    expect(text).toMatch(/✓ shelf 0\.2\.0 +apps\/shelf +1 upgrade step replays/)
    expect(text).toMatch(/✓ sites\/main\.json +2 apps; environments: local, production/)
    expect(text).toContain('Listed, not errors')
    expect(text).toContain('Needs an owner (changed since HEAD)')
    expect(text).toContain('grant added: Stock Keeper on shelf.item (read)')
    expect(text).toMatch(/Valid: 2 apps, 1 site\. 1 change needs an owner\./)
  })

  test('a folder with many changes for an owner shows the first twelve and counts the rest', async () => {
    const { root, edit } = committed()
    edit(SHELF, (m) => { for (let i = 1; i <= 20; i++) m.permissions.push({ table: 'shelf.item', role: `Made-up Role ${i}`, operations: { read: '*' } }) })
    const report = await validate({ paths: [root], since: 'HEAD' })
    expect(report.needsOwner).toHaveLength(20)
    const text = formatReport(report)
    expect(text).toContain('Made-up Role 12 on')
    expect(text).not.toContain('Made-up Role 13 on')
    expect(text).toContain('apps/shelf: and 8 more (--json lists them all)')
    expect(text).toContain('20 changes need an owner.')
  })

  test('an app or an instance that was read and still has errors is marked, with each error under it', async () => {
    const { root } = repo((edit) => {
      edit(SHELF, (m) => { m.tables[0].columns[2].reference_table = 'stock.shelf' })
      edit('sites/main.json', (s) => { s.settings['Made Up Table'] = [] })
    })
    const text = formatReport(await validate({ paths: [root] }))
    expect(text).toMatch(/✗ apps\/shelf\n +.*stock\.shelf/)
    expect(text).toMatch(/✗ sites\/main\.json\n +.*Made Up Table/)
    expect(text).toMatch(/✓ stock 0\.1\.0/)
  })

  test('errors are shown under the folder they are in, and the result counts them', async () => {
    const { root } = repo((edit) => edit(SHELF, (m) => { m.version = '0.3.0' }))
    const text = formatReport(await validate({ paths: [root] }))
    expect(text).toMatch(/✗ apps\/shelf\n +Migration history does not reach the app's version/)
    expect(text).toContain('Not valid: 1 error.')
  })
})

describe('the command', () => {
  test('it prints the report and exits 0 when everything is valid, 1 when something is wrong', async () => {
    const valid = await runMain(main, [fixture, `--cwd=${dirname(fixture)}`])
    expect(valid).toMatchObject({ code: 0, stderr: '' })
    expect(valid.stdout).toMatch(/✓ shelf 0\.2\.0 +validate\/apps\/shelf/)
    expect(valid.stdout).toMatch(/Valid: 2 apps, 1 site\. \(\d+(\.\d+)?s\)\n$/)

    const { root } = repo((edit) => edit(SHELF, (m) => { m.version = '9.9.9' }))
    const broken = await runMain(main, [root])
    expect(broken.code).toBe(1)
    expect(broken.stdout).toContain('✗')
  })

  test('--json prints the report as JSON with the seconds it took, and --since takes a commit either way', async () => {
    const { root } = committed()
    for (const since of [['--since', 'HEAD'], ['--since=HEAD']]) {
      const { code, stdout } = await runMain(main, [root, '--json', ...since])
      expect(code).toBe(0)
      expect(JSON.parse(stdout)).toMatchObject({ ok: true, needsOwner: [], seconds: expect.any(Number) })
    }
  })

  test('an option it does not know, or --since with no commit, exits 2 and says why', async () => {
    expect(await runMain(main, ['--frobnicate'])).toEqual({ code: 2, stdout: '', stderr: 'Featherbase: Unknown option --frobnicate. Run featherbase validate --help\n' })
    expect(await runMain(main, ['--since'])).toEqual({ code: 2, stdout: '', stderr: 'Featherbase: --since takes a commit, like --since origin/main\n' })
  })
})

// ADR 0037 §4: a package's page gets @featherbase/ui-kit and @featherbase/sdk from the platform at run time,
// so it may use only the names those two export. Every part of the kit is in that one list (22-Dec-2026).
describe("the platform's UI and SDK", () => {
  const withSource = (files: Record<string, string>) => {
    const made = repo()
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(made.root, 'apps/shelf', file)), { recursive: true })
      writeFileSync(join(made.root, 'apps/shelf', file), text)
    }
    return made.root
  }

  test('a package importing only the exported names is valid, the ones the kit passes on with export * too', async () => {
    const root = withSource({
      'src/App.tsx': `import { Button, DrillPane, PageHeader, useSidebarRows, type GridColumn, type SidebarItem } from '@featherbase/ui-kit'\nimport { appClient, AppStart } from '@featherbase/sdk'\n`,
      'src/icons.ts': `import { ChevronDown, fmtINR } from '@featherbase/ui-kit'\n`,
      'vite.config.ts': `import { featherbasePackage } from '@featherbase/sdk/vite'\n`,
    })
    expect((await validate({ paths: [root] })).errors).toEqual([])
  })

  test("a name the UI kit does not export is refused, with the file, the line and where to look for its new name", async () => {
    const root = withSource({ 'src/App.tsx': `import { createElement } from 'react'\nimport { Button, OldPicker, type OldColumn } from '@featherbase/ui-kit'\n` })
    const report = await validate({ paths: [root] })
    expect(report.ok).toBe(false)
    expect(report.errors).toEqual([{
      where: 'apps/shelf',
      message: 'src/App.tsx:2 imports OldPicker, OldColumn from @featherbase/ui-kit, which does not export them: renamed or removed at this platform commit? packages/ui-kit/src/index.ts lists what it exports',
    }])
  })

  test("another platform entry, a namespace import and the old names are refused", async () => {
    const root = withSource({
      'src/a.ts': `import { DrillPane } from '@featherbase/ui-kit/internal'\n`,
      'src/b.ts': `import * as kit from '@featherbase/ui-kit'\n`,
      'src/c.ts': `import { RecordLink } from '@featherbase/shop-floor'\nexport { rowHref } from '@featherbase/app-sdk'\n`,
      'src/d.ts': `const theme = await import('@featherbase/ui-kit/theme')\n`,
      'src/e.ts': `import { featherbasePackage } from '@featherbase/sdk/vite'\n`,
    })
    expect(messages((await validate({ paths: [root] })).errors).split('\n')).toEqual([
      'src/a.ts:1 imports @featherbase/ui-kit/internal, which is gone: use @featherbase/ui-kit',
      'src/b.ts:1 imports all of @featherbase/ui-kit: import the names it uses, so each one is checked',
      'src/c.ts:1 imports @featherbase/shop-floor, which is gone: use @featherbase/ui-kit',
      'src/c.ts:2 imports @featherbase/app-sdk, which is gone: use @featherbase/sdk',
      'src/d.ts:1 imports @featherbase/ui-kit/theme: an app uses the platform only through @featherbase/ui-kit and @featherbase/sdk, by their names',
      'src/e.ts:1 imports @featherbase/sdk/vite: an app uses the platform only through @featherbase/ui-kit and @featherbase/sdk, by their names',
    ])
  })

  test('a dynamic import is checked by the names it takes, in code and in a type', async () => {
    const root = withSource({
      'src/a.test.tsx': [
        `const { readSidebarRows, mergeSidebarSections: merge } = await import('@featherbase/ui-kit')`,
        `let sections: import('@featherbase/ui-kit').SidebarSection[] = []`,
        `const { OldRows } = await import('@featherbase/ui-kit')`,
        `let old: import('@featherbase/ui-kit').OldSection`,
        `const kit = await import('@featherbase/ui-kit')`,
      ].join('\n'),
    })
    expect(messages((await validate({ paths: [root] })).errors).split('\n')).toEqual([
      'src/a.test.tsx:3 imports OldRows from @featherbase/ui-kit, which does not export it: renamed or removed at this platform commit? packages/ui-kit/src/index.ts lists what it exports',
      'src/a.test.tsx:4 imports OldSection from @featherbase/ui-kit, which does not export it: renamed or removed at this platform commit? packages/ui-kit/src/index.ts lists what it exports',
      'src/a.test.tsx:5 imports all of @featherbase/ui-kit: import the names it uses, so each one is checked',
    ])
  })

  test('a default import is refused, alone or beside names: neither package has one', async () => {
    const root = withSource({
      'src/a.ts': `import kit from '@featherbase/ui-kit'\n`,
      'src/b.ts': `import kit, { Button } from '@featherbase/ui-kit'\n`,
      'src/none.ts': `export const none = 1\n`,
    })
    const refused = (where: string) => `${where} imports default from @featherbase/ui-kit, which does not export it: renamed or removed at this platform commit? packages/ui-kit/src/index.ts lists what it exports`
    expect(messages((await validate({ paths: [root] })).errors).split('\n')).toEqual([refused('src/a.ts:1'), refused('src/b.ts:1')])
  })

  test('an entry file passing on a file that is not there is an error naming both', () => {
    const { root } = repo()
    const entry = join(root, 'index.ts')
    writeFileSync(entry, `export * from './gone'\n`)
    expect(() => exportedNames(entry)).toThrow(`${entry} passes on ./gone, which is not there`)
  })

  test("an old entry says which package took its place", async () => {
    const root = withSource({
      'src/a.ts': [
        `import { readSidebarRows } from '@featherbase/shop-floor/sidebar'`,
        `import { HierarchyPicker } from '@featherbase/shop-floor/hierarchy'`,
        `import { appClient } from '@featherbase/shop-floor/app-client'`,
        `import { AppStart } from '@featherbase/shop-floor/app-start'`,
        `import { rowHref } from '@featherbase/app-sdk/rows'`,
      ].join('\n'),
    })
    expect(messages((await validate({ paths: [root] })).errors).split('\n')).toEqual([
      'src/a.ts:1 imports @featherbase/shop-floor/sidebar, which is gone: use @featherbase/ui-kit',
      'src/a.ts:2 imports @featherbase/shop-floor/hierarchy, which is gone: use @featherbase/ui-kit',
      'src/a.ts:3 imports @featherbase/shop-floor/app-client, which is gone: use @featherbase/sdk',
      'src/a.ts:4 imports @featherbase/shop-floor/app-start, which is gone: use @featherbase/sdk',
      'src/a.ts:5 imports @featherbase/app-sdk/rows, which is gone: use @featherbase/sdk',
    ])
  })

  test("an app's tests may use the platform's test kit; its screens may not", async () => {
    const root = withSource({
      'platform-test/rows.test.ts': `import { adminClient } from '@featherbase/app-test-kit'\n`,
      'frontend-test/setup.ts': `import { renderPage } from '@featherbase/app-test-kit'\n`,
      'src/page.test.tsx': `import { renderPage } from '@featherbase/app-test-kit'\n`,
      'vitest.platform.config.ts': `import { platformConfig } from '@featherbase/app-test-kit/vitest'\n`,
      'src/App.tsx': `import { renderPage } from '@featherbase/app-test-kit'\n`,
    })
    expect(messages((await validate({ paths: [root] })).errors).split('\n')).toEqual([
      "src/App.tsx:1 imports @featherbase/app-test-kit, which is for an app's tests: a test file, a folder ending in -test, or a vitest config",
    ])
  })

  test('what a package installed or built is not read', async () => {
    const root = withSource({ 'node_modules/x/index.js': `import { OldPicker } from '@featherbase/ui-kit'\n`, 'dist/client/a.js': `import{OldPicker}from"@featherbase/ui-kit"` })
    expect((await validate({ paths: [root] })).errors).toEqual([])
  })
})
