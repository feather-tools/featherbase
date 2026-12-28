// A grant limited to own rows may also count the people a row names
// (`person_columns`). The promises are the scenarios in permissions-and-roles;
// here the same rule is proved on every path that reads or changes a row, with
// a made-up app that ships a definition file only (test-apps/fixtures/errands-v1):
// Asha writes an errand and gives it to Bram; Chitra holds the same role.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { afterEach, describe, expect } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { expectRefused, expectStatus, grantRole, makePerson, makeTable, searchHits, tableRef } from './fixtures'
import { connectAgent, issueToken } from './agent-driver'
import { discoverPackages } from '../src/runtime-packages'
import { loadInstalledApps } from '../src/apps'
import { canSubscribe, eventVisibleTo } from '../src/realtime'
import { deleteStored } from '../src/storage'
import { sql } from '../src/db'

type Row = Record<string, any>
const APP = resolve('../..', 'test-apps/fixtures/errands-v1')
const ERRAND = tableRef('errands.errand')
const STEP = tableRef('errands.step')
const errandTable = (m: Row) => m.tables.find((t: Row) => t.name === 'errands.errand')
const ROLE = 'Errand Member'
const json = { 'Content-Type': 'application/json' }
const qs = (values: Record<string, unknown>) =>
  new URLSearchParams(Object.entries(values).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])).toString()

const directories: string[] = []
afterEach(async () => {
  await discoverPackages([])
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

/** The app's folder at `version`, with `change` applied to its definition. */
async function appFolder(version = '0.1.0', change: (manifest: Row) => void = () => {}) {
  const directory = await mkdtemp(resolve('test/.errands-'))
  directories.push(directory)
  await cp(APP, directory, { recursive: true })
  const file = resolve(directory, 'featherbase.json')
  const manifest = JSON.parse(await readFile(file, 'utf8'))
  manifest.version = version
  change(manifest)
  await writeFile(file, JSON.stringify(manifest))
  await writeFile(resolve(directory, 'package.json'), JSON.stringify({ name: 'featherbase-errands', type: 'module' }))
  return directory
}

async function world(admin: TestClient, createUser: CreateUserFn, directory = APP) {
  expect(await discoverPackages([directory])).toEqual([])
  await admin.post('/api/install_app', { name: 'errands' })
  const [asha, bram, chitra] = [await createUser({ roles: [ROLE] }), await createUser({ roles: [ROLE] }), await createUser({ roles: [ROLE] })]
  const make = async (to: TestClient | null, values: Row = {}) => String((await asha.post<Row>(ERRAND.url, {
    title: 'Book the hall', note: 'Ask for the big one', hours: 3, status: 'Started', assigned_to: to?.user ?? null,
    steps: [{ step: 'Ring the caretaker' }], ...values,
  })).row_id)
  const patch = async (client: TestClient, id: string, values: Row) =>
    client.fetch(ERRAND.rowUrl(id), { method: 'PATCH', body: JSON.stringify({ updated_at: (await admin.get<Row>(ERRAND.rowUrl(id))).updated_at, ...values }) })
  return { asha, bram, chitra, make, patch }
}
type World = Awaited<ReturnType<typeof world>>
/** What each of the three gets from one question. */
const each = async <T>(w: World, ask: (client: TestClient) => Promise<T>) =>
  ({ asha: await ask(w.asha), bram: await ask(w.bram), chitra: await ask(w.chitra) })
const status = async (res: Promise<Response>) => (await res).status

describe('reading an errand that names Bram', () => {
  test('lists, counts, groups, totals, narrowing, search, titles, reports and an agent find it for Asha and Bram only', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const id = await w.make(w.bram)
    // One more that names nobody: neither Bram nor Chitra may learn of it.
    await w.make(null, { title: 'Order chairs', hours: 5, steps: [] })
    await admin.post('/api/save_row', { table: 'Report', row: {
      row_id: 'Errand Report', ref_table: 'errands.errand', report_type: 'Report Builder', config: { columns: ['title', 'hours'], filters: [] } } })
    await grantRole(admin, { role: ROLE, table: 'Report', can_read: true })
    const answers = await each(w, async (client) => ({
      list: (await client.get<{ data: Row[] }>(ERRAND.listUrl({ fields: ['title', 'note', 'assigned_to'], order_by: 'hours asc' }))).data.map((r) => `${r.title}: ${r.note}`),
      byPerson: (await client.get<{ total: number }>(ERRAND.listUrl({ fields: ['row_id'], filters: [['assigned_to', '=', w.bram.user]] }))).total,
      count: (await client.post<{ count: number }>('/api/dashboard/count', { table: 'errands.errand' })).count,
      chart: (await client.post<{ data: { label: string; value: number }[] }>('/api/dashboard/chart', { table: 'errands.errand', group_by: 'status' })).data,
      sum: (await client.get<{ sum: string }>(`${ERRAND.url}:aggregate?${qs({ sum: 'hours' })}`)).sum,
      summary: (await client.get<{ sums: Row }>(`${ERRAND.url}:summary?${qs({ group_by: 'status', sums: ['hours'] })}`)).sums.hours,
      narrow: (await client.get<{ lists: { values: { count: number }[] }[] }>(`${ERRAND.url}:narrow?${qs({ lists: [{ path: [{ column: 'status' }] }] })}`))
        .lists[0]!.values.reduce((n, v) => n + v.count, 0),
      report: (await client.get<{ data: { label: string }[] }>(`/api/chart?${qs({ of: { report: 'Errand Report', group_by: 'title' } })}`)).data.map((d) => d.label).sort(),
      // #1664: the number and the chart any app's page may ask for.
      number: (await client.get<{ count: number }>(`/api/number?${qs({ of: { table: 'errands.errand' } })}`)).count,
      bars: (await client.get<{ data: { value: number }[] }>(`/api/chart?${qs({ of: { table: 'errands.errand', group_by: 'assigned_to' } })}`)).data.reduce((n, bar) => n + bar.value, 0),
      search: (await searchHits(client, 'Book the hall')).map((hit) => hit.title),
      titles: (await client.post<{ titles: Row[] }>('/api/row_titles', { rows: [{ table: 'errands.errand', row_id: id }] })).titles.map((t) => t.title),
      people: Object.keys(await client.post<Row>('/api/row_people', { table: 'errands.errand', rows: [id], columns: ['assigned_to'] })),
      agent: (await (await connectAgent(await issueToken(client))).ok<{ total: number }>('query_rows', { table: 'errands.errand' })).total,
    }))
    expect(answers).toEqual({
      asha: { list: ['Book the hall: Ask for the big one', 'Order chairs: Ask for the big one'], byPerson: 1, count: 2, chart: [{ label: 'Started', value: 2 }],
        sum: '8', summary: '8', narrow: 2, report: ['Book the hall', 'Order chairs'], number: 2, bars: 2, search: ['Book the hall'], titles: ['Book the hall'], people: [id], agent: 2 },
      bram: { list: ['Book the hall: Ask for the big one'], byPerson: 1, count: 1, chart: [{ label: 'Started', value: 1 }],
        sum: '3', summary: '3', narrow: 1, report: ['Book the hall'], number: 1, bars: 1, search: ['Book the hall'], titles: ['Book the hall'], people: [id], agent: 1 },
      chitra: { list: [], byPerson: 0, count: 0, chart: [], sum: '0', summary: '0', narrow: 0, report: [], number: 0, bars: 0, search: [], titles: [], people: [], agent: 0 },
    })
  })

  test('the row, its steps, history, comments, files, print and capabilities open for Asha and Bram only', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    await grantRole(admin, { role: ROLE, table: ['Comment', 'File', 'Version'], can_read: true, can_create: true })
    const id = await w.make(w.bram)
    await expectStatus(await w.patch(w.bram, id, { note: 'Rang them' }), 200)
    const comment = (client: TestClient) => status(client.fetch('/api/save_row', {
      method: 'POST', headers: json, body: JSON.stringify({ table: 'Comment', row: { ref_table: 'errands.errand', ref_name: id, content: 'On it' } }) }))
    expect([await comment(w.bram), await comment(w.chitra)]).toEqual([201, 403])
    const form = new FormData()
    form.append('file', new File(['plan'], 'plan.txt', { type: 'text/plain' }))
    for (const [k, v] of Object.entries({ ref_table: 'errands.errand', ref_name: id, is_private: '1' })) form.append(k, v)
    const { file_url } = (await (await expectStatus(await w.asha.fetch('/api/upload_file', { method: 'POST', body: form }), 201)).json()) as { file_url: string }
    const steps = await sql`select row_id from errands.step where parent = ${id}`
    const step = String(steps[0]!.row_id)
    try {
      const about = (table: string) => tableRef(table).listUrl({ fields: ['row_id'], filters: [['ref_table', '=', 'errands.errand'], ['ref_name', '=', id]] })
      const found = async (client: TestClient, url: string) => (await client.get<{ total: number }>(url)).total > 0
      const opens = await each(w, async (client) => ({
        row: await status(client.fetch(ERRAND.rowUrl(id))),
        steps: await found(client, STEP.listUrl({ fields: ['step'] })),
        step: await status(client.fetch(STEP.rowUrl(step))),
        activity: await status(client.fetch(`/api/activity/errands.errand/${id}`)),
        history: await found(client, about('Version')),
        comments: await found(client, about('Comment')),
        files: await found(client, about('File')),
        file: await status(client.fetch(file_url)),
        print: await status(client.fetch(`/api/print/errands.errand/${id}`)),
        links: await status(client.fetch(`${ERRAND.rowUrl(id)}:connections`)),
        may: await status(client.fetch(`${ERRAND.rowUrl(id)}:capabilities`)),
      }))
      const open = { row: 200, steps: true, step: 200, activity: 200, history: true, comments: true, files: true, file: 200, print: 200, links: 200, may: 200 }
      const shut = { row: 403, steps: false, step: 403, activity: 403, history: false, comments: false, files: false, file: 403, print: 403, links: 403, may: 403 }
      expect(opens).toEqual({ asha: open, bram: open, chitra: shut })
      // #1740: an errand that is not there answers Chitra as this one does, so she cannot tell which it is.
      const answer = async (row: string) => {
        const res = await w.chitra.fetch(ERRAND.rowUrl(row))
        return { status: res.status, body: (await res.text()).replaceAll(row, '<row>') }
      }
      expect(await answer('no-such-errand')).toEqual(await answer(id))
      const may = async (client: TestClient) => {
        const c = await client.get<Row>(`${ERRAND.rowUrl(id)}:capabilities`)
        return { write: c.write, delete: c.delete }
      }
      expect([await may(w.asha), await may(w.bram)]).toEqual([{ write: true, delete: true }, { write: true, delete: false }])
    } finally {
      await deleteStored(file_url).catch(() => {})
    }
  })

  test('a link from another table finds it only for who may read it, both ways', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const id = await w.make(w.bram)
    const bill = await makeTable(admin, { name: 'Errand Bill', columns: ['amount:Int', { column_name: 'errand', column_type: 'Reference', reference_table: 'errands.errand' }] })
    await grantRole(admin, { role: ROLE, table: 'Errand Bill', can_read: true })
    await admin.post(bill.url, { amount: 40, errand: id })
    const billsOf = bill.listUrl({ fields: ['amount'], filters: [['errand', 'related', { table: 'errands.errand', filters: [['title', '=', 'Book the hall']] }]] })
    const billed = ERRAND.listUrl({ fields: ['title'], filters: [['row_id', 'related', { table: 'Errand Bill', column: 'errand', filters: [] }]] })
    const total = async (client: TestClient, url: string) => (await client.get<{ total: number }>(url)).total
    expect(await each(w, async (client) => [await total(client, billsOf), await total(client, billed)]))
      .toEqual({ asha: [1, 1], bram: [1, 1], chitra: [0, 0] })
  })

  test('someone acting as Bram sees what Bram sees, and as Chitra nothing', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const id = await w.make(w.bram)
    const manager = await createUser({ roles: ['System Manager'] })
    for (const [person, code] of [[w.bram, 200], [w.chitra, 403]] as const) {
      await expectStatus(await manager.fetch('/api/view_as/start', { method: 'POST', headers: json, body: JSON.stringify({ person: person.user, switch: true }) }), 200)
      expect(await status(manager.fetch(ERRAND.rowUrl(id)))).toBe(code)
    }
  })

  test('a live update reaches only who may open the row at that moment, and a deletion none of them', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const id = await w.make(w.bram)
    const event = (name: string) => ({ channel: 'list:errands.errand', event: name, payload: { table: 'errands.errand', row_id: id } })
    const told = (name: string) => each(w, (client) => eventVisibleTo(client.user!, event(name)))
    const watch = (client: TestClient) => canSubscribe({ row_id: client.user! } as Parameters<typeof canSubscribe>[0], `row:errands.errand:${id}`)
    expect(await told('updated')).toEqual({ asha: true, bram: true, chitra: false })
    expect(await each(w, watch)).toEqual({ asha: true, bram: true, chitra: false })
    await expectStatus(await w.patch(w.asha, id, { assigned_to: w.chitra.user }), 200)
    expect(await told('updated')).toEqual({ asha: true, bram: false, chitra: true })
    expect(await told('deleted')).toEqual({ asha: false, bram: false, chitra: false })
    expect(await eventVisibleTo('Administrator', event('deleted'))).toBe(true)
  })

  test('a live update on a table limited to its creators still reaches every reader, as before', async ({ admin, createUser }) => {
    const notes = await makeTable(admin, { name: 'Plain Note', columns: ['t'] })
    await grantRole(admin, { role: 'Plain Role', table: 'Plain Note', own_rows_only: true, can_read: true })
    const reader = await createUser({ roles: ['Plain Role'] })
    const row = await admin.post<Row>(notes.url, { t: 'x' })
    expect(await eventVisibleTo(reader.user!, { channel: 'list:Plain Note', event: 'updated', payload: { table: 'Plain Note', row_id: row.row_id } })).toBe(true)
  })
})

describe('changing an errand', () => {
  test('bulk edit, import and bulk delete judge each row as it is stored', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const mine = await w.make(w.bram)
    const other = await w.make(null, { title: 'Order chairs' })
    const act = (client: TestClient, action: string, body: Row) =>
      status(client.fetch(`${ERRAND.url}:${action}`, { method: 'POST', headers: json, body: JSON.stringify(body) }))
    expect(await act(w.bram, 'bulk-edit', { rows: [mine], values: { status: 'Done' } })).toBe(201)
    // Naming himself in the same change does not open the second row.
    expect(await act(w.bram, 'bulk-edit', { rows: [mine, other], values: { assigned_to: w.bram.user } })).toBe(403)
    // #1667: a row a person can't read counts as not there, so the import answers and changes nothing of it.
    const upsert = async (client: TestClient, id: string) =>
      (await client.post<{ updated: number; inserted: number }>(`${ERRAND.url}:import`, { key_column: 'row_id', rows: [{ row_id: id, note: 'From a file', assigned_to: client.user }] }))
    const wrote = async (client: TestClient, id: string) => { const { updated, inserted } = await upsert(client, id); return updated + inserted }
    expect([await wrote(w.bram, mine), await wrote(w.bram, other), await wrote(w.chitra, mine)]).toEqual([1, 0, 0])
    const spare = await w.make(w.bram, { title: 'Spare' })
    expect(await act(w.bram, 'bulk-delete', { rows: [spare] })).toBe(403)
    expect([...await sql`select title, note, assigned_to from errands.errand where row_id <> ${spare} order by title`]).toEqual([
      { title: 'Book the hall', note: 'From a file', assigned_to: w.bram.user },
      { title: 'Order chairs', note: 'Ask for the big one', assigned_to: null },
    ])
  })

  test('the person named may change its steps, and handing it on answers with nothing of the row', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const id = await w.make(w.bram)
    await expectStatus(await w.patch(w.bram, id, { steps: [{ step: 'Ring the caretaker' }, { step: 'Pay' }] }), 200)
    const handed = (await (await expectStatus(await w.patch(w.bram, id, { assigned_to: w.chitra.user }), 200)).json()) as Row
    expect(handed.row_id).toBe(id)
    for (const column of ['title', 'note', 'hours', 'steps', 'assigned_to']) expect(handed).not.toHaveProperty(column)
    expect(await each(w, (client) => status(client.fetch(ERRAND.rowUrl(id))))).toEqual({ asha: 200, bram: 403, chitra: 200 })
    expect((await admin.get<Row>(ERRAND.rowUrl(id))).steps).toHaveLength(2)
  })

  test('a form is submitted, cancelled and amended by the person it names, though they may not read that column', async ({ admin, createUser }) => {
    const forms = await makeTable(admin, { name: 'Errand Form', is_submittable: true,
      columns: ['title', { column_name: 'approver', column_type: 'Reference', reference_table: 'Person', tier: 'restricted' }] })
    await grantRole(admin, { role: 'Form Role', table: 'Errand Form', own_rows_only: true, person_columns: ['approver'],
      can_read: true, can_create: true, can_submit: true, can_cancel: true, can_amend: true })
    const [bram, chitra] = [await createUser({ roles: ['Form Role'] }), await createUser({ roles: ['Form Role'] })]
    const { row_id } = await admin.post<Row>(forms.url, { title: 'Leave', approver: bram.user })
    const url = forms.rowUrl(String(row_id))
    expect(await bram.get<Row>(url)).not.toHaveProperty('approver')
    const act = async (client: TestClient, name: string) => (await client.fetch(`${url}:${name}`, { method: 'POST', headers: json, body: '{}' })).ok
    expect([await act(chitra, 'submit'), await act(bram, 'submit'), await act(chitra, 'cancel'), await act(bram, 'cancel'), await act(chitra, 'amend'), await act(bram, 'amend')])
      .toEqual([false, true, false, true, false, true])
  })
})

describe('a tick in the list', () => {
  test('the person named gets a tick to click and save; someone else with the role gets none', async ({ admin, createUser }) => {
    const ticked = await appFolder('0.1.0', (m) => errandTable(m).columns.push({ column_name: 'done', label: 'Done', column_type: 'Check', in_list_view: true }))
    const w = await world(admin, createUser, ticked)
    const id = await w.make(w.bram)
    type List = { data: Row[]; writable?: Record<string, string[]> }
    const list = (client: TestClient) => client.get<List>(ERRAND.listUrl({ fields: ['row_id', 'updated_at'], writable: ['done'] }))
    const bram = await list(w.bram)
    expect(bram.writable).toEqual({ done: [id] })
    const res = await w.bram.fetch(ERRAND.rowUrl(id), { method: 'PATCH', headers: json, body: JSON.stringify({ done: true, updated_at: bram.data[0].updated_at }) })
    expect([res.status, res.status === 200 ? '' : await res.text()]).toEqual([200, ''])
    expect((await admin.get<Row>(ERRAND.rowUrl(id))).done).toBe(true)
    expect(await list(w.chitra)).toMatchObject({ data: [], writable: { done: [] } })
  })
})

describe('two grants that reach different columns', () => {
  // A member reads every column of the jobs they created; of a job that only names them, not its budget or lines.
  async function jobs(admin: TestClient, createUser: CreateUserFn) {
    await makeTable(admin, { name: 'Job Line', kind: 'sub_table', columns: ['item'] })
    const job = await makeTable(admin, { name: 'Job', track_changes: true, title_column: 'title', columns: [
      'title', { column_name: 'budget', column_type: 'Int', tier: 'restricted' },
      { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'lines', column_type: 'Sub-table', row_table: 'Job Line', tier: 'restricted' }] })
    const role = 'Job Doer'
    await grantRole(admin, { role, table: 'Job', own_rows_only: true, person_columns: ['doer'], can_read: true })
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Job', role, operation: 'read', scope_mode: 'creator', column_rule: 'every' } })
    await grantRole(admin, { role, table: 'Job', own_rows_only: true, can_create: true, can_write: true })
    await grantRole(admin, { role, table: ['Version', 'Job Line'], can_read: true })
    const [asha, bram] = [await createUser({ roles: [role] }), await createUser({ roles: [role] })]
    const id = String((await asha.post<Row>(job.url, { title: 'Paint', doer: bram.user })).row_id)
    await expectStatus(await admin.fetch(job.rowUrl(id), { method: 'PATCH', body: JSON.stringify({ updated_at: (await admin.get<Row>(job.rowUrl(id))).updated_at, budget: 900 }) }), 200)
    return { job, asha, bram, id }
  }

  test('a column reached only on rows one created is hidden, unfilterable and unsummed on a row that only names them', async ({ admin, createUser }) => {
    const { job, asha, bram, id } = await jobs(admin, createUser)
    const seen = async (client: TestClient) => ({
      list: (await client.get<{ data: Row[] }>(job.listUrl({ fields: ['title', 'budget'] }))).data.map((r) => [r.title, r.budget]),
      filtered: (await client.get<{ total: number }>(job.listUrl({ fields: ['title'], filters: [['budget', '>', 0]] }))).total,
      sum: (await client.get<{ sum: string }>(`${job.url}:aggregate?${qs({ sum: 'budget' })}`)).sum,
      open: (await client.get<Row>(job.rowUrl(id))).budget,
    })
    expect(await seen(asha)).toEqual({ list: [['Paint', 900]], filtered: 1, sum: '900', open: 900 })
    expect(await seen(bram)).toEqual({ list: [['Paint', null]], filtered: 0, sum: '0', open: undefined })
  })

  // #1759: a file is compared with its own earlier import's rows only in what its person reads on every row they list.
  test('an import asked whether a file came before leaves out a column they read only on some of their rows', async ({ admin, createUser }) => {
    const { job, bram } = await jobs(admin, createUser)
    const context = { run_id: 'his', file_name: 'jobs.csv', sheet_name: 'Sheet1', fingerprint: 'one', part: 1, parts: 1 }
    await bram.post(`${job.url}:import`, { rows: [{ title: 'Sand', doer: bram.user }], context })
    const before = (rows: Row[]) => bram.post<{ brought: Row | null }>(`${job.url}:import-before`, { run_ids: ['his'], columns: ['title', 'budget'], rows, within_ms: 2000 })
    // The budget is his to read on a job he created, not on one that only names him: it is no part of the comparison.
    expect((await before([{ title: 'Sand', budget: 5 }])).brought).toMatchObject({ told: { rows: 1 } })
    expect((await before([{ title: 'Scrape', budget: 5 }])).brought).toBeNull()
  })

  // #1667: a file's rows are matched to stored ones only by a value its person may read on that row.
  test('an import matches a row by a column only where its person reads that column', async ({ admin, createUser }) => {
    const { job, asha, bram, id } = await jobs(admin, createUser)
    const match = (as: TestClient) => as.post<Row>(`${job.url}:import`, { key_column: 'budget', rows: [{ budget: 900, title: 'Painted' }] })
    // Bram is named on the job and doesn't read its budget: his file finds no row by it, and adds none he may not write.
    await expectRefused(match(bram), 403, 'budget')
    expect((await admin.get<Row>(job.rowUrl(id))).title).toBe('Paint')
    // Asha created it and reads the budget there: hers is matched.
    expect(await match(asha)).toMatchObject({ updated: 1, inserted: 0 })
    expect((await admin.get<Row>(job.rowUrl(id))).title).toBe('Painted')
  })

  test('nor may they list its history, which carries that column, or filter by its lines', async ({ admin, createUser }) => {
    const { job, asha, bram, id } = await jobs(admin, createUser)
    const history = tableRef('Version').listUrl({ fields: ['row_id'], filters: [['ref_table', '=', 'Job'], ['ref_name', '=', id]] })
    expect((await asha.get<{ total: number }>(history)).total).toBeGreaterThan(0)
    expect((await bram.get<{ total: number }>(history)).total).toBe(0)
    // Asked of a whole list, the answer is for the row reached least.
    const held = job.listUrl({ fields: ['title'], filters: [['row_id', 'related', { table: 'Job Line', column: 'parent', filters: [] }]] })
    await expectRefused(bram.get(held), 403)
  })
})

describe('a file in a column', () => {
  // #1751 beside PERM-007: a member reads the payslip column only on the jobs they created or that name them.
  test('read only on one\'s own rows opens on a row that names them, and on no other', async ({ admin, createUser }) => {
    const job = await makeTable(admin, { name: 'Slip Job', title_column: 'title', columns: [
      'title', { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' }, { column_name: 'payslip', column_type: 'Attach', tier: 'restricted' }] })
    const role = 'Slip Doer'
    await grantRole(admin, { role, table: 'Slip Job', can_read: true })
    await grantRole(admin, { role, table: 'Slip Job', tier: 'restricted', own_rows_only: true, person_columns: ['doer'], can_read: true })
    await grantRole(admin, { role, table: 'File', can_read: true })
    const [bram, chitra] = [await createUser({ roles: [role] }), await createUser({ roles: [role] })]
    const urls: string[] = []
    const upload = async (name: string) => {
      const form = new FormData()
      form.append('file', new File([name], name, { type: 'text/plain' }))
      for (const [k, v] of Object.entries({ ref_table: 'Slip Job', is_private: '1' })) form.append(k, v)
      const { file_url } = (await (await expectStatus(await admin.fetch('/api/upload_file', { method: 'POST', body: form }), 201)).json()) as { file_url: string }
      urls.push(file_url)
      return file_url
    }
    try {
      const [his, theirs] = [await upload('june.txt'), await upload('july.txt')]
      const named = String((await admin.post<Row>(job.url, { title: 'June', doer: bram.user, payslip: his })).row_id)
      const other = String((await admin.post<Row>(job.url, { title: 'July', payslip: theirs })).row_id)
      const on = async (client: TestClient, id: string) => (await client.get<{ files: Row[] }>(`/api/files/${encodeURIComponent('Slip Job')}/${id}`)).files.map((f) => f.file_url)
      const inFileTable = async (client: TestClient, url: string) => (await client.get<{ total: number }>(tableRef('File').listUrl({ fields: ['row_id'], filters: [['file_url', '=', url]] }))).total
      const seen = async (client: TestClient) => ({
        named: await on(client, named), other: await on(client, other),
        table: [await inFileTable(client, his), await inFileTable(client, theirs)],
        open: [await status(client.fetch(his)), await status(client.fetch(theirs))],
      })
      expect(await seen(bram)).toEqual({ named: [his], other: [], table: [1, 0], open: [200, 403] })
      expect(await seen(chitra)).toEqual({ named: [], other: [], table: [0, 0], open: [403, 403] })
    } finally {
      for (const url of urls) await deleteStored(url).catch(() => {})
    }
  })
})

describe('the setting', () => {
  test('is refused on a grant for every row, on a column that is no link to a person, on another table and on a sub-table', async ({ admin }) => {
    await makeTable(admin, { name: 'Set Step', kind: 'sub_table', columns: [{ column_name: 'by', column_type: 'Reference', reference_table: 'Person' }] })
    await makeTable(admin, { name: 'Set Errand', columns: ['title', { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' },
      { column_name: 'role', column_type: 'Reference', reference_table: 'Role' }] })
    await grantRole(admin, { role: 'Set Role', table: [] })
    const save = async (table: string, [parent, name]: [string, string], scope_mode = 'creator') => {
      const [column] = await sql`select row_id from column_def where parent = ${parent} and column_name = ${name}`
      return admin.post('/api/save_row', { table: 'Permission', row: { ref_table: table, role: 'Set Role', operation: 'read', scope_mode, column_rule: 'basic',
        person_columns: [{ target_column: String(column!.row_id) }] } })
    }
    await expectRefused(save('Set Errand', ['Set Errand', 'doer'], 'all'), 417, 'own rows')
    await expectRefused(save('Set Errand', ['Set Errand', 'title']), 417, 'title')
    await expectRefused(save('Set Errand', ['Set Errand', 'role']), 417, 'role')
    await expectRefused(save('Set Errand', ['Set Step', 'by']), 417, 'Set Errand')
    await expectRefused(save('Set Step', ['Set Step', 'by']), 417, 'Set Step')
    await save('Set Errand', ['Set Errand', 'doer'])
  })

  test('follows a renamed column, and stops counting one that no longer links to a person', async ({ admin, createUser }) => {
    const errands = await makeTable(admin, { name: 'Ren Errand', columns: ['title', { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' }] })
    await grantRole(admin, { role: 'Ren Role', table: 'Ren Errand', own_rows_only: true, person_columns: ['doer'], can_read: true })
    const bram = await createUser({ roles: ['Ren Role'] })
    const { row_id } = await admin.post<Row>(errands.url, { title: 'x', doer: bram.user })
    const sees = async () => [await status(bram.fetch(errands.rowUrl(String(row_id)))), (await bram.get<{ total: number }>(errands.listUrl({ fields: ['row_id'] }))).total]
    await admin.post(`${errands.defUrl}/rename_column`, { from: 'doer', to: 'given_to' })
    expect(await sees()).toEqual([200, 1])
    await sql`update column_def set column_type = 'Data', reference_table = null where parent = 'Ren Errand' and column_name = 'given_to'`
    expect(await sees()).toEqual([403, 0])
  })

  // #1656: the tags in use are counted from the rows a person may read.
  test('the tags in use are those of the rows that name them, not of anyone else\'s', async ({ admin, createUser }) => {
    const errands = await makeTable(admin, { name: 'Tag Errand', columns: ['title', { column_name: 'doer', column_type: 'Reference', reference_table: 'Person' }] })
    await grantRole(admin, { role: 'Tag Errand Role', table: 'Tag Errand', own_rows_only: true, person_columns: ['doer'], can_read: true })
    const [bram, chitra] = [await createUser({ roles: ['Tag Errand Role'] }), await createUser({ roles: ['Tag Errand Role'] })]
    for (const [title, doer, tag] of [['his', bram.user, 'paint'], ['hers', chitra.user, 'secret'], ['nobody\'s', null, 'hidden']] as const) {
      const { row_id } = await admin.post<Row>(errands.url, { title, doer })
      await admin.post('/api/tags', { table: 'Tag Errand', row_id: String(row_id), tag })
    }
    const inUse = async (as: TestClient) => (await as.get<{ tags: { tag: string }[] }>('/api/tags/Tag%20Errand')).tags.map((t) => t.tag)
    expect(await inUse(bram)).toEqual(['paint'])
    expect(await inUse(chitra)).toEqual(['secret'])
  })

  test('the simple permission matrix leaves such a grant alone', async ({ admin }) => {
    const matrix = await makeTable(admin, { name: 'Mat Errand', columns: [{ column_name: 'doer', column_type: 'Reference', reference_table: 'Person' }] })
    await grantRole(admin, { role: 'Mat Role', table: matrix.name, own_rows_only: true, person_columns: ['doer'], can_read: true })
    await expectRefused(admin.post('/api/permissions/Mat%20Errand', { role: 'Mat Role', can_read: true, can_delete: true }), 417, 'individual Permission Rows')
  })
})

describe('an app from a definition file alone', () => {
  test('gives its role the person picker and what an assignment needs, and nothing more of Person', async ({ admin, createUser }) => {
    const w = await world(admin, createUser)
    const dev = await makePerson({ full_name: 'Dev Rao', email: 'dev@example.test' })
    const people = await w.asha.get<{ data: Row[] }>(tableRef('Person').listUrl({ fields: ['row_id', 'full_name'], filters: [['full_name', 'like', '%Dev Rao%']] }))
    expect(people.data).toEqual([expect.objectContaining({ row_id: dev, full_name: 'Dev Rao' })])
    await expectRefused(w.asha.get(tableRef('Person').listUrl({ fields: ['email'] })), 417)
    expect(await w.asha.get<Row>(tableRef('Person').rowUrl(dev))).not.toHaveProperty('email')
    const todo = { table: 'ToDo', row: { description: 'Ring', allocated_to: dev } }
    await expectStatus(await w.asha.fetch('/api/save_row', { method: 'POST', headers: json, body: JSON.stringify(todo) }), 201)
  })

  test('an upgrade adds the setting, follows a renamed column, and withdraws it, each at once', async ({ admin, createUser }) => {
    const step = (id: string, fromVersion: string, toVersion: string, operations: Row[]) => ({ id, fromVersion, toVersion, operations })
    // Each step changes something, as an upgrade's must: a grant change alone needs none, so the note's words change too.
    const words = (n: number): Row => ({ kind: 'alterColumn', table: 'errands.errand', column: 'note', from: { label: n === 1 ? 'Note' : `Note ${n}` }, to: { label: `Note ${n + 1}` } })
    const steps = [
      step('count_people', '0.1.0', '0.2.0', [words(1)]),
      step('rename', '0.2.0', '0.3.0', [{ kind: 'renameColumn', table: 'errands.errand', from: 'assigned_to', to: 'doer' }]),
      step('creators', '0.3.0', '0.4.0', [words(2)]),
    ]
    const column = (m: Row, name: string) => errandTable(m).columns.find((c: Row) => c.column_name === name)
    const plain = (m: Row) => { delete m.permissions[0].person_columns }
    const renamed = (m: Row) => { column(m, 'assigned_to').column_name = 'doer'; m.permissions[0].person_columns = ['doer'] }
    const v1 = await appFolder('0.1.0', plain)
    const w = await world(admin, createUser, v1)
    const id = await w.make(w.bram)
    const later = [
      await appFolder('0.2.0', (m) => { column(m, 'note').label = 'Note 2'; m.migrations = steps.slice(0, 1) }),
      await appFolder('0.3.0', (m) => { column(m, 'note').label = 'Note 2'; renamed(m); m.migrations = steps.slice(0, 2) }),
      await appFolder('0.4.0', (m) => { column(m, 'note').label = 'Note 3'; renamed(m); plain(m); m.migrations = steps }),
    ]
    expect(await discoverPackages([v1, ...later])).toEqual([])
    await loadInstalledApps()
    let held = '0.1.0'
    const opens = (client: TestClient) => status(client.fetch(ERRAND.rowUrl(id), { headers: { 'X-Featherbase-App-Version': `errands@${held}` } }))
    const upgrade = async (version: string) => {
      const plan = await admin.post<{ planId: string; permissions: Row[] }>('/api/preview_app_upgrade', { name: 'errands', version })
      await admin.post('/api/upgrade_app', { name: 'errands', version, planId: plan.planId })
      await admin.post('/api/activate_app_upgrade', { name: 'errands', version })
      held = version
      return plan.permissions
    }
    const bram = () => opens(w.bram)
    expect(await bram()).toBe(403)
    expect(await upgrade('0.2.0')).toContainEqual({ grant: expect.objectContaining({ table: 'errands.errand', person_columns: ['assigned_to'] }) })
    expect(await bram()).toBe(200)
    await upgrade('0.3.0')
    expect(await bram()).toBe(200)
    await upgrade('0.4.0')
    expect(await bram()).toBe(403)
    expect(await opens(w.asha)).toBe(200)
  })

  test('an upgrade can let the person named change a row but not pass it on, beside the rule for its creator', async ({ admin, createUser }) => {
    const plain = (m: Row) => { delete m.permissions[0].person_columns }
    const words = (n: number): Row => ({ kind: 'alterColumn', table: 'errands.errand', column: 'note', from: { label: n === 1 ? 'Note' : `Note ${n}` }, to: { label: `Note ${n + 1}` } })
    const steps = [
      { id: 'let_doers', fromVersion: '0.1.0', toVersion: '0.2.0', operations: [words(1)] },
      { id: 'and_hours', fromVersion: '0.2.0', toVersion: '0.3.0', operations: [words(2)] },
    ]
    // The creator's rule reaches every column; the one for the person named leaves out who it is assigned to.
    const doers = (m: Row, n: number, update: string[]) => {
      plain(m)
      errandTable(m).columns.find((c: Row) => c.column_name === 'note').label = `Note ${n}`
      m.permissions.push({ table: 'errands.errand', role: 'Errand Member', scope_mode: 'creator', person_columns: ['assigned_to'], operations: { read: '*', update } })
      m.migrations = steps.slice(0, n - 1)
    }
    const v1 = await appFolder('0.1.0', plain)
    const w = await world(admin, createUser, v1)
    const id = await w.make(w.bram)
    expect(await discoverPackages([v1, await appFolder('0.2.0', (m) => doers(m, 2, ['note'])), await appFolder('0.3.0', (m) => doers(m, 3, ['note', 'hours']))])).toEqual([])
    await loadInstalledApps()
    const change = async (client: TestClient, version: string, values: Row) => {
      const { updated_at } = await (await admin.fetch(ERRAND.rowUrl(id), { headers: { 'X-Featherbase-App-Version': `errands@${version}` } })).json() as Row
      return status(client.fetch(ERRAND.rowUrl(id), { method: 'PATCH', headers: { ...json, 'X-Featherbase-App-Version': `errands@${version}` }, body: JSON.stringify({ ...values, updated_at }) }))
    }
    const upgrade = async (version: string) => {
      const { planId } = await admin.post<{ planId: string }>('/api/preview_app_upgrade', { name: 'errands', version })
      await admin.post('/api/upgrade_app', { name: 'errands', version, planId })
      await admin.post('/api/activate_app_upgrade', { name: 'errands', version })
    }
    await upgrade('0.2.0')
    expect(await change(w.bram, '0.2.0', { note: 'On it' })).toBe(200)
    expect(await change(w.bram, '0.2.0', { hours: 5 })).toBe(403)
    // Changing one rule leaves the other in place.
    await upgrade('0.3.0')
    expect(await change(w.bram, '0.3.0', { hours: 5 })).toBe(200)
    expect(await change(w.bram, '0.3.0', { assigned_to: w.asha.user })).toBe(403)
    expect(await change(w.asha, '0.3.0', { assigned_to: null })).toBe(200)
  })

  for (const [what, change, message] of [
    ['a column the table does not have', (p: Row) => { p.person_columns = ['doer'] }, /errands\.errand.*doer/],
    ['people on a grant for every row', (p: Row) => { p.scope_mode = 'all' }, /own rows/],
    ['an empty list', (p: Row) => { p.person_columns = [] }, /person_columns/],
  ] as const)
    test(`is refused for ${what}`, async () => {
      const [failure] = await discoverPackages([await appFolder('0.1.0', (m) => change(m.permissions[0]))])
      expect(failure?.error).toMatch(message)
    })

  test("a column of a table that is not the app's own is checked when it is installed", async ({ admin }) => {
    const other = await appFolder('0.1.0', (m) => {
      m.permissions.push({ table: 'Comment', role: ROLE, scope_mode: 'creator', person_columns: ['content'], operations: { read: '*' } })
    })
    expect(await discoverPackages([other])).toEqual([])
    await expectRefused(admin.post('/api/install_app', { name: 'errands' }), 417, 'content')
  })
})
