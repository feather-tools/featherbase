// Dash's scope provider on the real platform: the platform's own resolvePersonScope calls it, and
// it reads real rows of the core Tables through the platform's provider read context, one reader
// per job in #967's table. Made-up stores (9901, 9902 in one cluster; 9903 in another) and people.
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readFile } from 'node:fs/promises'
import type { TestClient } from '@featherbase/app-test-kit'
import { describe, expect, vi } from 'vitest'
import { test as pgTest } from '@featherbase/app-test-kit'
import { availableRuntimeVersions } from '@featherbase/app-test-kit'
import { NoPersonScope, resolvePersonScope } from '@featherbase/app-test-kit'
import { sql } from '@featherbase/app-test-kit'
import { APP_DIR, VERSION, createCoreTables, installApp, pinned, saveRow } from './helpers'

vi.setConfig({ testTimeout: 60_000 })

const test = pgTest.extend<{ admin: TestClient }>({ admin: async ({ admin }, use) => use(pinned(admin)) })

async function binding() {
  const manifest = JSON.parse(await readFile(resolve(APP_DIR, 'featherbase.json'), 'utf8'))
  const digest = availableRuntimeVersions().find(p => p.name === 'dash')!.digest
  const module = await import(`${pathToFileURL(resolve(APP_DIR, 'dist/server.mjs')).href}?artifact=${digest}`)
  return { app: 'dash', title: manifest.title, version: VERSION, tables: manifest.scopeProvider.tables, unmarkedTables: manifest.scopeProvider.unmarkedTables,
    optionalTables: manifest.scopeProvider.optionalTables ?? [],
    identifiers: manifest.scopeProvider.identifiers ?? [], provide: module.scopeProviders.org_chart }
}

const SARI = ['010101001', '010101002']
const LEHENGA = ['010101003']
const BELTS = ['010404001']

/** The app installed, the core Tables created, and a made-up org chart. */
async function setup(admin: TestClient, createUser: (o: { email: string }) => Promise<TestClient>, { without = [] as string[], withoutSiteKind = false } = {}) {
  await installApp(admin)
  await createCoreTables(admin, { without, withoutSiteKind })
  const save = (table: string, row: Record<string, unknown>) => saveRow(admin, table, row)
  for (const [code, name] of [['NORTH', 'North'], ['SOUTH', 'South']]) await save('Cluster', { code, name })
  for (const region of ['East', 'West']) await save('Operating Region', { region })
  for (const [code, name, cluster, operating_region] of [['LKS', 'Lakeside', 'NORTH', 'East'], ['HIL', 'Hillview', 'NORTH', 'East'], ['RIV', 'Riverside', 'SOUTH', 'West']])
    await save('Site', { code, name, is_store: true, cluster, operating_region })
  await save('Site', { code: 'WHS', name: 'Warehouse', is_store: false, cluster: 'NORTH' })
  await save('Site', { code: 'HOF', name: 'Head Office', is_store: false, operating_region: 'East' })
  for (const [plant_code, plant_type, site] of [['9901', 'Store', 'LKS'], ['9981', 'Warehouse', 'LKS'], ['9902', 'Store', 'HIL'], ['9903', 'Store', 'RIV'], ['9980', 'Warehouse', 'WHS']])
    await save('Plant', { plant_code, plant_type, site })
  for (const [row_id, name] of [['LKS-F1', 'Ground'], ['LKS-F2', 'First']]) await save('Store Floor', { row_id, name, site: 'LKS' })
  for (const [row_id, name, site, floor] of [['LKS-S1', 'Sarees', 'LKS', 'LKS-F1'], ['LKS-S2', 'Lehenga', 'LKS', 'LKS-F1'], ['LKS-S3', 'Belts', 'LKS', 'LKS-F2'], ['HIL-S1', 'Hillview Belts', 'HIL', null]])
    await save('Section', { row_id, name, site, floor, status: 'Active' })
  await save('Division', { division: 'Fashion' })
  await save('Subdivision', { subdivision: 'Womenswear', division: 'Fashion' })
  for (const category of ['Sarees', 'Accessories']) await save('Category', { category, subdivision: 'Womenswear' })
  const tree = (code: string) => ({ category: BELTS.includes(code) ? 'Accessories' : 'Sarees', subdivision: 'Womenswear', division: 'Fashion' })
  for (const code of [...SARI, ...LEHENGA, ...BELTS, '010909001']) await save('Subcategory', { row_id: code, subcategory: `Made-up ${code}`, subcategory_type: 'Merchandise', ...tree(code) })
  const place = (id: string, store: string, subcategory: string, section: string, over: object = {}) =>
    save('Section Subcategory', { section_subcategory_id: id, store, subcategory, section, starts_on: '2026-01-01', ...over })
  await place('P1', 'LKS', SARI[0], 'LKS-S1')
  await place('P2', 'LKS', SARI[1], 'LKS-S1')
  await place('P3', 'LKS', LEHENGA[0], 'LKS-S2')
  await place('P4', 'LKS', BELTS[0], 'LKS-S3')
  await place('P5', 'HIL', BELTS[0], 'HIL-S1')
  // Over, and yet to come: neither is in force.
  await place('P6', 'LKS', '010909001', 'LKS-S1', { ends_on: '2026-02-01' })
  await place('P7', 'LKS', '010909001', 'LKS-S2', { starts_on: '2999-01-01' })

  let number = 100
  /** Someone on the staff list, with these jobs (on Lakeside unless a job says otherwise). */
  const reader = async (jobs: Record<string, unknown>[], status = 'Current') => {
    const person = await createUser({ email: `p-${++number}@example.test` })
    await save('Employee', { employee_code: String(number), name: `Made-up ${number}`, person: person.user, status })
    for (const [i, job] of jobs.entries())
      await save('Job Assignment', { assignment_id: `JA-${number}-${i}`, employee: String(number), site: 'LKS', starts_on: '2026-01-01', ...job })
    return person.user!
  }
  /** Someone on the staff list with these Merchandise Assignments and no job. */
  const buyer = async (assignments: Record<string, unknown>[]) => {
    const person = await createUser({ email: `p-${++number}@example.test` })
    await save('Employee', { employee_code: String(number), name: `Made-up ${number}`, person: person.user, status: 'Current' })
    for (const [i, row] of assignments.entries())
      await save('Merchandise Assignment', { assignment_id: `MA-${number}-${i}`, employee: String(number), starts_on: '2026-01-01', ...row })
    return person.user!
  }
  /** Someone on the staff list with no job, named head of these clusters (cluster_manager holds their Employee id, as text). */
  const head = async ({ clusters = [] as string[] }) => {
    const person = await createUser({ email: `p-${++number}@example.test` })
    await save('Employee', { employee_code: String(number), name: `Made-up ${number}`, person: person.user, status: 'Current' })
    for (const code of clusters) await saveRow(admin, 'Cluster', { row_id: code, cluster_manager: String(number), updated_at: await updatedAt(admin, 'Cluster', code) })
    return person.user!
  }
  return { reader, buyer, head, save, place }
}
async function updatedAt(admin: TestClient, table: string, id: string) {
  const { data: [row] } = await admin.get<{ data: { updated_at: string }[] }>(`/api/table/${encodeURIComponent(table)}?filters=${encodeURIComponent(JSON.stringify([['row_id', '=', id]]))}&fields=${encodeURIComponent(JSON.stringify(['updated_at']))}`)
  return row.updated_at
}
const stores = (scope: { filters: Record<string, string[]> }[]) => scope.map(place => place.filters.store[0])
const sections = (scope: { label: string; filters: Record<string, string[]> }[]) => scope.map(place => [place.label, place.filters.subcategory])

const byStore = (scope: { filters: Record<string, string[]> }[]) => Object.fromEntries(scope.map(p => [p.filters.store[0], p.filters.subcategory]))
const codeOf = async (person: string) => String((await sql`select row_id from featherbase.employee where person = ${person}`)[0].row_id)
const buyerSection = async (save: (t: string, r: Record<string, unknown>) => Promise<unknown>, id: string, buyer: string, region: string, codes: string[], ends_on?: string) => {
  await save('Buyer Section', { buyer_section_id: id, name: id, operating_region: region, buyer, starts_on: '2026-01-01', ...(ends_on ? { ends_on } : {}) })
  for (const code of codes) await save('Buyer Section Subcategory', { buyer_section_subcategory_id: `${id}-${code}`, buyer_section: id, subcategory: code, starts_on: '2026-01-01' })
}
const SCOPE_TABLES = ['Employee', 'Job Assignment', 'Site', 'Plant', 'Section', 'Section Subcategory', 'Merchandise Assignment', 'Subcategory', 'Department', 'Department Section', 'Cluster',
  'Buyer Section', 'Buyer Section Subcategory']

// Each job's rule is proved, rule for rule, on the stand-in in src/provider.test.ts. Here one made-up org chart is
// read through the platform's own resolvePersonScope, to prove the stand-in matches the platform: real rows, the
// platform's provider read context, the bundle the instance loads.
describe('the org_chart scope provider on the platform', () => {
  test('reads a whole made-up org chart: each job (#967), merchandise assignment (#4588), Buyer Section (#1246) and named head', async ({ admin, createUser }) => {
    const { reader, buyer, head, save, place } = await setup(admin, createUser)
    const scopeOf = async (person: string) => resolvePersonScope(person, await binding())
    const reachesNothing = async (person: string, why: string) => expect(scopeOf(person), why).rejects.toMatchObject(new NoPersonScope('scope'))

    // The manifest names the Tables the provider reads, all unmarked; #1277: and, marked as deciding scope, the
    // business role Tables and the switch; HR's titles, unmarked and optional. None of the core Tables is marked.
    const bound = await binding()
    expect(bound.tables).toEqual([...SCOPE_TABLES, 'dash.business_role', 'dash.business_role_permission', 'dash.title_map', 'dash.role_assignment', 'dash.access_source', 'Designation'])
    expect(bound.unmarkedTables).toEqual([...SCOPE_TABLES, 'Designation'])
    for (const table of SCOPE_TABLES) expect((await admin.get<{ decides_scope?: boolean }>(`/api/table/${encodeURIComponent(table)}:meta`)).decides_scope ?? false, table).toBe(false)

    // Staff get their section's subcategories, in force today.
    expect(await scopeOf(await reader([{ job: 'Staff', section: 'LKS-S1' }]))).toEqual([{
      label: '9901 / Section: Sarees', filters: { store: ['9901'], subcategory: SARI },
      basis: 'section_staff', reasons: [{ text: 'Staff job assignment', since: '2026-01-01' }],
    }])
    // A Team Leader gets their section; both Team Leaders of one section get all of it.
    const leaders = [await scopeOf(await reader([{ job: 'Team Leader', section: 'LKS-S1' }])), await scopeOf(await reader([{ job: 'Team Leader', section: 'LKS-S1' }]))]
    expect(leaders.map(sections)).toEqual([[['9901 / Section: Sarees', SARI]], [['9901 / Section: Sarees', SARI]]])
    expect(leaders[0][0]).toMatchObject({ basis: 'team_leader' })
    // An acting Team Leader says so.
    const [acting] = await scopeOf(await reader([{ job: 'Team Leader', section: 'LKS-S1', acting: true }]))
    expect(acting.reasons).toEqual([{ text: 'Acting Team Leader job assignment', since: '2026-01-01' }])
    // A Floor Manager gets their floor's sections, and no other floor's.
    expect(sections(await scopeOf(await reader([{ job: 'Floor Manager', floor: 'LKS-F1' }])))).toEqual([['9901 / Section: Lehenga', LEHENGA], ['9901 / Section: Sarees', SARI]])
    // A Store Manager gets their store whole, through its Store plant alone.
    const store = await scopeOf(await reader([{ job: 'Store Manager' }]))
    expect(store).toMatchObject([{ label: '9901', filters: { store: ['9901'] }, basis: 'store_manager' }])
    expect(store[0].filters).not.toHaveProperty('subcategory')
    // A Cluster Manager gets every store in the cluster of the site on their job row, and no site that is not a store.
    expect(stores(await scopeOf(await reader([{ job: 'Cluster Manager' }])))).toEqual(['9901', '9902'])
    expect(stores(await scopeOf(await reader([{ job: 'Cluster Manager', site: 'RIV' }])))).toEqual(['9903'])
    // #1458 (owner, 28-Nov-2026): their own region only; Owner Directors (business roles) see the whole company.
    for (const job of ['Director', 'Managing Director', 'Chief Operating Officer']) {
      expect(stores(await scopeOf(await reader([{ job, site: 'HOF' }]))), job).toEqual(['9901', '9902'])
      expect(stores(await scopeOf(await reader([{ job, site: 'RIV' }]))), job).toEqual(['9903'])
    }
    // A whole store and a section of it stay two places, and another store stays narrow.
    expect(sections(await scopeOf(await reader([{ job: 'Store Manager' }, { job: 'Team Leader', section: 'LKS-S1' }, { job: 'Team Leader', site: 'HIL', section: 'HIL-S1' }]))))
      .toEqual([['9901', undefined], ['9901 / Section: Sarees', SARI], ['9902 / Section: Hillview Belts', BELTS]])
    // Reaching nothing: no section, no department yet, a site in no cluster, head office staff.
    for (const job of ['Staff', 'Team Leader']) await reachesNothing(await reader([{ job }]), `${job} with no section`)
    await reachesNothing(await reader([{ job: 'Department Manager' }]), 'a Department Manager before departments are filled')
    await reachesNothing(await reader([{ job: 'Cluster Manager', site: 'HOF' }]), 'a Cluster Manager on a site in no cluster')
    await reachesNothing(await reader([{ job: 'Head office staff', site: 'HOF' }]), 'head office staff')
    // What never widens a scope: a job that has ended or not begun, someone who has left, someone the staff list does not know.
    await reachesNothing(await reader([{ job: 'Store Manager', ends_on: '2026-02-01' }]), 'an ended job')
    await reachesNothing(await reader([{ job: 'Store Manager', starts_on: '2999-01-01' }]), 'a job not begun')
    await reachesNothing(await reader([{ job: 'Store Manager' }], 'Left'), 'a leaver')
    await reachesNothing((await createUser({ email: 'p-999@example.test' })).user!, 'someone the staff list does not know')

    // rama_dw #4588: a buyer gets their subcategory in every store of their region.
    const belts = await buyer([{ responsibility: 'Buyer', division: 'Fashion', subdivision: 'Womenswear', category: 'Accessories', subcategory: BELTS[0], operating_region: 'East' }])
    expect(await scopeOf(belts)).toEqual(['9901', '9902'].map(code => ({
      label: `${code} / Assigned subcategories`, filters: { store: [code], subcategory: BELTS },
      basis: 'assignment', reasons: [{ text: 'Buyer merchandise assignment', since: '2026-01-01' }],
    })))
    // A category head with no region gets the whole category in every store.
    const categoryHead = await scopeOf(await buyer([{ responsibility: 'Category head', division: 'Fashion', subdivision: 'Womenswear', category: 'Sarees' }]))
    expect(categoryHead.map(p => [p.filters.store[0], p.filters.subcategory])).toEqual(['9901', '9902', '9903'].map(code => [code, ['010101001', '010101002', '010101003', '010909001']]))
    // rama_dw #4588: the head a cluster names gets its stores whole, and says why.
    const named = await scopeOf(await head({ clusters: ['NORTH'] }))
    expect(stores(named)).toEqual(['9901', '9902'])
    expect(named[0]).toMatchObject({ basis: 'cluster_manager', reasons: [{ text: 'Named head of cluster NORTH' }] })

    // #1246: report scope follows Buyer Sections where the instance has them (featherbase #1247), else the Buyer rows.
    // A buyer with only a Buyer Section gets its subcategories in the stores of its region; an empty one gives nothing.
    const sectionBuyer = await buyer([])
    await reachesNothing(sectionBuyer, 'a buyer with no Buyer Section')
    await buyerSection(save, 'Empty Buyer Section', await codeOf(sectionBuyer), 'East', [])
    await reachesNothing(sectionBuyer, 'a Buyer Section that buys nothing yet')
    await buyerSection(save, 'Sari Buyer Section', await codeOf(sectionBuyer), 'East', SARI, '2099-12-31')
    const bought = await scopeOf(sectionBuyer)
    expect(byStore(bought)).toEqual({ '9901': SARI, '9902': SARI })
    expect(bought[0].reasons).toEqual([{ text: 'Buyer for Sari Buyer Section (Buyer Section)', since: '2026-01-01', until: '2099-12-31' }])
    // What never widens a scope: a job on a section of another site, or a placement into another store's section.
    await place('X1', 'HIL', '010909001', 'LKS-S2')
    expect(sections(await scopeOf(await reader([{ job: 'Staff', section: 'LKS-S2' }, { job: 'Team Leader', section: 'HIL-S1' }])))).toEqual([['9901 / Section: Lehenga', LEHENGA]])

    // #1280 (owner, 18-Nov-2026): a site's status, then its kind, decides whether it is an open store; is_store only
    // where neither is set. Last, since the new open store widens the East region.
    const site = async (code: string, plant_code: string, row: Record<string, unknown>) => {
      await save('Site', { code, name: `Made-up ${code}`, operating_region: 'East', ...row })
      await save('Plant', { plant_code, plant_type: 'Store', site: code })
    }
    await site('PLN', '9904', { is_store: true, site_kind: 'Store', status: 'Planned' })
    await site('CLS', '9905', { is_store: true, status: 'Closed' })
    // A Group is virtual: even marked is_store, it is no store.
    await site('GHO', '9906', { is_store: true, site_kind: 'Group' })
    await site('NEW', '9907', { is_store: false, site_kind: 'Store', status: 'Open' })
    expect(stores(await scopeOf(await reader([{ job: 'Director', site: 'HOF' }])))).toEqual(['9901', '9902', '9907'])
    // A Store Manager or a section's staff at a site that is no open store reach none of its plants.
    for (const code of ['PLN', 'GHO']) {
      await save('Section', { row_id: `${code}-S1`, name: `${code} Sarees`, site: code, status: 'Active' })
      await save('Section Subcategory', { section_subcategory_id: `${code}-P1`, store: code, subcategory: SARI[0], section: `${code}-S1`, starts_on: '2026-01-01' })
    }
    for (const job of [{ job: 'Store Manager', site: 'PLN' }, { job: 'Store Manager', site: 'GHO' }, { job: 'Staff', site: 'PLN', section: 'PLN-S1' }, { job: 'Staff', site: 'GHO', section: 'GHO-S1' }])
      await reachesNothing(await reader([job]), `${job.job} at ${job.site}`)
  })

  // Two changes that take away part of a scope, in a world of their own so the org chart's answers above stay fixed.
  test('an East Buyer Section narrows an all-region Buyer row; an undone (retired) placement no longer reaches its Team Leader', async ({ admin, createUser }) => {
    const { reader, buyer, save, place } = await setup(admin, createUser)
    // #1246: a subcategory an East Buyer Section takes leaves an all-region Buyer row's buyer in the East, and not in the West.
    const old = await buyer([{ responsibility: 'Buyer', division: 'Fashion', subdivision: 'Womenswear', category: 'Sarees' }])
    const before = byStore(await resolvePersonScope(old, await binding()))
    const other = await buyer([])
    await buyerSection(save, 'East saris', await codeOf(other), 'East', [SARI[0]])
    const after = byStore(await resolvePersonScope(old, await binding()))
    expect(after['9903']).toEqual(before['9903'])
    expect(after['9901']).toEqual(before['9901'].filter((code: string) => code !== SARI[0]))
    expect(after['9902']).toEqual(before['9902'].filter((code: string) => code !== SARI[0]))

    // #1191: a subcategory added at once reaches the Team Leader at once; undone, it reaches them no
    // more. Undo ends the row the day before it started and retires it: a scope provider sees retired
    // rows (ADR 0019), so the end date is what takes it away.
    const person = await reader([{ job: 'Team Leader', section: 'LKS-S1' }])
    const added = await place('P-ADDED', 'LKS', BELTS[0], 'LKS-S1', { starts_on: '2026-03-01' })
    expect(sections(await resolvePersonScope(person, await binding()))).toEqual([['9901 / Section: Sarees', [...SARI, ...BELTS].sort()]])
    await admin.post('/api/save_row', { table: 'Section Subcategory', row: { row_id: added.row_id, updated_at: added.updated_at, ends_on: '2026-02-28' } })
    await admin.post(`/api/table/Section%20Subcategory/${encodeURIComponent(String(added.row_id))}:retire`, { reason: 'Undone' })
    expect(sections(await resolvePersonScope(person, await binding()))).toEqual([['9901 / Section: Sarees', SARI]])
  })
})

describe('the org_chart scope provider on an instance of another shape', () => {
  test('without the Buyer Section Tables, a buyer reaches exactly what their Buyer rows give', async ({ admin, createUser }) => {
    const { buyer } = await setup(admin, createUser, { without: ['Buyer Section Subcategory', 'Buyer Section'] })
    const person = await buyer([{ responsibility: 'Buyer', division: 'Fashion', subdivision: 'Womenswear', category: 'Accessories', subcategory: BELTS[0], operating_region: 'East' }])
    expect(byStore(await resolvePersonScope(person, await binding()))).toEqual({ '9901': BELTS, '9902': BELTS })
  })

  test('whose Site has no site_kind or status yet, is_store alone decides and nothing fails', async ({ admin, createUser }) => {
    const { reader, save } = await setup(admin, createUser, { withoutSiteKind: true })
    await save('Site', { code: 'OLD', name: 'Made-up OLD', is_store: true, operating_region: 'East' })
    await save('Plant', { plant_code: '9904', plant_type: 'Store', site: 'OLD' })
    expect(stores(await resolvePersonScope(await reader([{ job: 'Director', site: 'HOF' }]), await binding()))).toEqual(['9901', '9902', '9904'])
  })
})
