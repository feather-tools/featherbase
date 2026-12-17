// What featherbase.json declares for the report: its one dataset (the organisation's Dives),
// the reads and their policies, the bar's store picker, the Dive's outside
// site, its settings and secret, and every read grant the report and stage D
// will need (an upgrade adds a grant only for a role it newly declares: featherbase #617, #1192).
import { describe, expect, it } from 'vitest'
import manifest from '../featherbase.json' with { type: 'json' }
import { DASH_ROLES, reads } from './server.ts'
import { EMBED_ORIGIN } from './platform-reports.test-support.ts'
import { PROVIDER_FIELDS, PROVIDER_TABLES } from './provider.ts'
import { BASE_TABLES } from './my-sections.ts'
import { BUYER_TABLES } from './buyers.ts'
import { DESIGNATION, SHADOW_TABLES } from './business-roles-server.ts'
import { READ_ROLES } from './report-eligibility.ts'
import { ACCESS_SOURCE } from './access-source.ts'
import { SWITCH_OVER_LOG } from './switch-over.ts'
import { PERMISSION_CHANGE } from './permission-grid-server.ts'
import { OPTIONAL_PROVIDER_TABLES } from './provider.ts'
import { REACHES_CHOICES } from './business-roles.ts'

const datasets = (manifest as unknown as { datasets: { name: string; source: string }[] }).datasets
const operations = manifest.reads.operations as Record<string, { policy: { kind: string; readRoles?: string[] }; outbound?: boolean; needs?: string[] }>
const ROLES = ['Dash All-Stores Reader', 'Dash Reader', 'Report Access Manager', 'Team Report Manager', 'View As Tester', 'Act As Tester']

describe("the app's name in the manifest", () => {
  it('is Dash everywhere: title, identifier, roles and Table group', () => {
    expect(manifest.title).toBe('Dash')
    expect(manifest.name).toBe('dash')
    expect(manifest.roles).toEqual(ROLES)
    // #1340: the business roles, the Title Map, hand changes, report grants, what decides Dash access, setup runs and
    // access decisions are listed under People in Featherbase.
    expect([...new Set(manifest.tables.map(table => table.module))]).toEqual(['Dash', 'People'])
    expect(manifest.tables.filter(table => table.module === 'People').map(table => table.name))
      .toEqual(['dash.report_access', 'dash.business_role', 'dash.title_map', 'dash.role_assignment', 'dash.access_source', 'dash.setup_run', 'dash.access_decision'])
  })
})

describe('the report in the manifest', () => {
  // #1366: Dash copies no sales figures into Featherbase; its one dataset is the organisation's
  // Dives, which Add a Dive reads live from MotherDuck.
  it("declares only the organisation's Dives as a dataset, on the instance's MotherDuck source", () => {
    expect(datasets.map(d => [d.name, d.source])).toEqual([['organisation_dives', 'motherduck']])
  })

  it('declares a handler for every read, and a read for every handler', () => {
    expect(Object.keys(operations).sort()).toEqual(Object.keys(reads).sort())
  })

  it("scopes the report's reads by the reader's places", () => {
    expect(['stores', 'report', 'embed_session'].map(name => [name, operations[name].policy.kind, operations[name].policy.readRoles]))
      .toEqual(['stores', 'report', 'embed_session'].map(name => [name, 'person_scope', ROLES.filter(role => role !== 'Report Access Manager' && role !== 'Team Report Manager' && role !== 'View As Tester' && role !== 'Act As Tester')]))
  })

  it('declares only the two Dive openers and the Dive list for Add a Dive (#1169) as calling out', () => {
    expect(Object.entries(operations).filter(([, o]) => o.outbound).map(([name]) => name).sort()).toEqual(['dive_choices', 'embed_open', 'embed_session'])
  })

  it('draws the store picker and the month picker (#750) in the top bar, setting ?store= and ?month=', () => {
    expect(manifest.bar).toEqual([{ picker: 'Store', options: 'stores', sets: 'store', hiddenWhen: 'view', dependsOn: ['report'] }, { picker: 'Month', options: 'months', sets: 'month', hiddenWhen: 'view', dependsOn: ['report'] }])
  })

  it("lets anyone who can open the app read the month picker's options: they hold no figure", () => {
    expect(operations.months.policy).toEqual(operations.me.policy)
  })

  it("opens Dash for exactly the app's own roles (#1172)", () => {
    expect([...DASH_ROLES].sort()).toEqual([...manifest.roles].sort())
  })

  it("frames only MotherDuck's embed site", () => {
    expect(manifest.frameOrigins).toEqual([EMBED_ORIGIN])
  })

  it("takes the Dive's account from an optional setting, so an instance without one says the report couldn't open; each Dive's id is on its report's row", () => {
    expect(manifest.settings).toEqual([{ name: 'embed_service_account', required: false }, { name: 'linked_tables', required: false }])
  })

  it('reads the MotherDuck token as a secret, and the embed token as an optional one', () => {
    expect(manifest.secrets).toEqual(['MOTHERDUCK_TOKEN', { name: 'MOTHERDUCK_EMBED_TOKEN', optional: true }])
  })

  it('gives the embed token only to the two reads that open a Dive (#1139)', () => {
    expect(Object.entries(operations).filter(([, o]) => o.needs?.includes('MOTHERDUCK_EMBED_TOKEN')).map(([name]) => name).sort())
      .toEqual(['embed_open', 'embed_session'])
  })
})

describe('what Dash owns and what it reads', () => {
  it('owns its list of Dives, its entry Table, and the report access Tables (#1046)', () => {
    expect([manifest.entryTable, manifest.tables.map(table => table.name)])
      .toEqual(['dash.report', ['dash.report', 'dash.report_bundle', 'dash.report_bundle_member', 'dash.report_access', ...SHADOW_TABLES, ACCESS_SOURCE, SWITCH_OVER_LOG, PERMISSION_CHANGE,
        // #1340: each setup run as one record, and the owner's decisions on who loses Dash.
        'dash.setup_run', 'dash.access_decision']])
  })

  // #1277: the business role Tables and the switch decide who reaches what, so only a System Manager writes them; the
  // report access Tables stay ordinary, so role grants decide who gives reports.
  it('decides scope with the business role Tables and the switch, and nothing else of its own', () => {
    expect(manifest.tables.filter(table => (table as { decides_scope?: boolean }).decides_scope).map(table => table.name)).toEqual([...SHADOW_TABLES, ACCESS_SOURCE])
  })

  it("declares a read of every Table its scope provider and Your sections read, and of nothing else", () => {
    // #1046: and its own report access Tables, read as the app so a reader needs no grant on them.
    expect(Object.keys(manifest.baseTables.read).sort()).toEqual([...new Set([...PROVIDER_TABLES, ...BASE_TABLES, ...BUYER_TABLES,
      'dash.report_access', 'dash.report_bundle', 'dash.report_bundle_member',
      // #1218: the business roles in shadow, and the HR title they map from.
      ...SHADOW_TABLES, DESIGNATION,
      // #1277: the switch and the switch-over's log.
      ACCESS_SOURCE, SWITCH_OVER_LOG,
      // #1340: the owner's decisions on who loses Dash, which Who Would Gain Or Lose Access reads.
      'dash.access_decision'])].sort())
  })

  // #1277: and the business role Tables, the switch and HR's titles, which business roles read.
  it('declares the Tables the scope provider reads, as the provider lists them', () => {
    expect(manifest.scopeProvider.tables).toEqual([...PROVIDER_TABLES, ...SHADOW_TABLES, ACCESS_SOURCE, DESIGNATION])
    expect(manifest.scopeProvider.unmarkedTables).toEqual([...PROVIDER_TABLES, DESIGNATION])
    expect(manifest.scopeProvider.optionalTables).toEqual([...OPTIONAL_PROVIDER_TABLES, DESIGNATION])
  })

  it('asks for every column the provider reads', () => {
    const read = manifest.baseTables.read as Record<string, string[]>
    for (const table of PROVIDER_TABLES) expect(read[table], table).toEqual(expect.arrayContaining(PROVIDER_FIELDS[table]))
  })

  it("says Dash report, so people don't take it for the platform's Report Table", () => {
    const added = manifest.migrations.flatMap(m => m.operations as { kind: string; table?: { name: string; label: string } }[]).filter(o => o.kind === 'addTable' && o.table?.name === 'dash.report')
    expect([manifest.tables[0].label, added.map(o => o.table?.label)]).toEqual(['Dash report', ['Dash report']])
  })

  // #1159: off by default, so every report keeps the bar until its Dive has its own pickers.
  it("marks a report whose Dive has its own Store and Month pickers, with a check that's off until set, added by a migration step", () => {
    const column = manifest.tables[0].columns.find(c => c.column_name === 'pickers_in_dive') as { column_type?: string; default?: unknown } | undefined
    const added = manifest.migrations.flatMap(m => m.operations as unknown as { kind: string; table?: string; column?: { column_name: string } }[])
      .filter(o => o.kind === 'addColumn' && o.table === 'dash.report' && o.column?.column_name === 'pickers_in_dive')
    expect([column?.column_type, column?.default ?? null, added.length]).toEqual(['Check', null, 1])
  })

  it('offers the three filter shapes and no filter on a report', () => {
    const shape = manifest.tables[0].columns.find(column => column.column_name === 'filter_shape') as { choices?: string } | undefined
    expect(shape?.choices?.split('\n')).toEqual(['One store and subcategories', 'Whole stores', 'Stores and subcategories', 'No filter'])
  })
})

describe('the read grants, declared before the first install', () => {
  const granted = (role: string) => manifest.permissions.filter(p => p.role === role).map(p => p.table).sort()

  it('give every app role a read of the entry Table, which opening the app needs', () => {
    expect(ROLES.every(role => granted(role).includes('dash.report'))).toBe(true)
  })

  it('give the Reader nothing else: the report opens its Dive through its places, never a Table', () => {
    expect(granted('Dash Reader')).toEqual(['dash.report'])
  })

  // Siraj, 11-Nov-2026 ("Drop whatever is not implemented"): no section editor or reviewer role.
  // #1192 (same day): Dash All-Stores Reader reaches every store. #1217: Team Report Manager gives reports to their team.
  it('declares only the roles Dash uses', () => {
    expect(manifest.roles).toEqual(['Dash All-Stores Reader', 'Dash Reader', 'Report Access Manager', 'Team Report Manager', 'View As Tester', 'Act As Tester'])
  })

  // #1218: how far a business role reaches is a required choice on the role, in the step that adds the Table and in its declaration.
  it('declares Reaches on the business role, the same in its step and its Table', () => {
    const step = manifest.migrations.find(m => m.id === 'business_roles_shadow')!.operations as { table: { name: string; columns: { column_name: string }[] } }[]
    const inStep = step.find(op => op.table.name === 'dash.business_role')!.table.columns.find(c => c.column_name === 'reaches')
    const declared = manifest.tables.find(t => t.name === 'dash.business_role')!.columns.find(c => c.column_name === 'reaches')
    // #1277 adds Region with an alterColumn step.
    const widened = (manifest.migrations.find(m => m.id === 'business_roles_live')!.operations as { kind: string; column?: string; to?: object }[]).find(op => op.kind === 'alterColumn' && op.column === 'reaches')!
    expect([{ ...inStep, ...widened.to }, (declared as { choices?: string }).choices?.split('\n')]).toEqual([declared, [...REACHES_CHOICES]])
  })

  // #1218: the comparison judges today's reports by the same roles the platform enforces on these reads.
  it('names in report-eligibility.ts the roles its report and embed reads require', () => {
    expect(['report', 'embed_session'].map(name => [...operations[name].policy.readRoles!].sort())).toEqual([[...READ_ROLES].sort(), [...READ_ROLES].sort()])
  })

  it('give the All-Stores Reader only the read of the entry Table, and every read the Reader has', () => {
    expect(granted('Dash All-Stores Reader')).toEqual(['dash.report'])
    const scoped = Object.entries(operations).filter(([, op]) => op.policy.readRoles?.includes('Dash Reader')).map(([name]) => name)
    expect(scoped.length).toBeGreaterThan(0)
    expect(scoped.filter(name => !operations[name].policy.readRoles!.includes('Dash All-Stores Reader'))).toEqual([])
  })

  it('give no app role the people Tables: who reads contacts and stints is the scopes\' to decide (#683)', () => {
    expect(manifest.permissions.filter(p => ['Employee', 'Job Assignment'].includes(p.table))).toEqual([])
  })

  it('grant reads only, apart from the Report Access Manager on the report access Tables (#1046) and adding reports (#1169)', () => {
    const writes = manifest.permissions.filter(p => Object.keys(p).sort().join() !== 'can_read,role,table' || (p as { can_read?: boolean }).can_read !== true)
    expect(writes.map(p => [p.role, p.table])).toEqual([['Report Access Manager', 'dash.report'],
      ['Report Access Manager', 'dash.report_bundle'], ['Report Access Manager', 'dash.report_bundle_member'], ['Report Access Manager', 'dash.report_access'],
      // #1217: a Team Report Manager writes only the access rows they made, and the save rule takes them only from Dash's own actions.
      ['Team Report Manager', 'dash.report_access'],
      // #1218: the business roles in shadow; no delete, a hand change is marked removed.
      // A System Manager writes them all the same (#437); the grid's change log is read here and written by the grid's save.
      ...SHADOW_TABLES.map(table => ['Report Access Manager', table]),
      // #1340: who decides who loses Dash, as who sees Who Would Gain Or Lose Access.
      ['Report Access Manager', 'dash.access_decision']])
    expect(manifest.permissions.find(p => p.role === 'Team Report Manager' && p.table === 'dash.report_access')).toEqual({
      table: 'dash.report_access', role: 'Team Report Manager', scope_mode: 'creator', operations: { read: '@basic', create: '@basic', update: '@basic' } })
  })

  it('lets a Report Access Manager read and create reports, never change or delete one (#1169)', () => {
    expect(manifest.permissions.find(p => p.table === 'dash.report' && p.role === 'Report Access Manager'))
      .toEqual({ table: 'dash.report', role: 'Report Access Manager', operations: { read: '@basic', create: '@basic' } })
  })
})

// What later steps declared beside the reads and grants above. The steps' history itself is the platform's to
// check against the release branch (platform-suite upgrade-chain.test.ts).
describe('what later version steps declared', () => {
  it("declares Put back, the people reads, Site's kind and status, and Dash Reader as the opener of a report given from Waiting for access", () => {
    expect(manifest.actions.operations.put_back).toEqual({ policy: { kind: 'table' }, authorization: { kind: 'generic' } })
    expect(manifest.baseTables.read['Section Subcategory']).not.toContain('updated_by')
    expect(manifest.people).toEqual({ describe: 'describe_people', sections: 'worked_out' })
    expect(manifest.reads.operations.describe_people).toEqual({ policy: { kind: 'table' }, authorization: { kind: 'generic' } })
    expect(manifest.baseTables.read.Site).toEqual(['name', 'is_store', 'cluster', 'operating_region', 'site_kind', 'status'])
    expect(manifest.access.grant.opener).toBe('Dash Reader')
  })
})
