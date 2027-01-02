// #1765: a System Manager removes an app that is switched off, whether or not its code is still delivered.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import postgres from 'postgres'
import { afterAll, afterEach, beforeAll, describe, expect } from 'vitest'
import { test } from './pg-test'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { activeApps } from '../src/app-lifecycle'
import { discoverPackages } from '../src/runtime-packages'
import { createTable, createView } from '../src/table-engine'
import { renameTable } from '../src/table-rename'
import type { TestClient } from 'feather-testing-postgres'
import { expectRefused, expectStatus, grantRole } from './fixtures'
import { appFolder, codeGone, counts, install, link, preview, remove, said, save, switchOff, table, text } from './app-removal-world'
import { conversationWorld, say } from './conversation-world'
import { APP as COPIES, LINES, SALES, Warehouse, dailySales, forecastLines, install as installCopies, load, removeFolders, writeApp } from './read-only-copy-app'
import { loadLock } from '../src/dataset-loads'
import { pinned, TICKETS_DIRECTORY } from './tickets-world'

describe('an installation remembers which Tables it took over', () => {
  test('a Table that was there before is recorded, one it made is not, and a rename follows', async ({ admin }) => {
    await createTable({ name: 'Yard', module: 'Places', columns: [text('title')] })
    await install(admin, [await appFolder('storeroom', [table('storeroom.shelf'), table('Yard'), table('Crate')])], 'storeroom')
    const taken = async () => (await sql`select adopted_tables from installed_app where name = 'storeroom'`)[0].adopted_tables
    expect(await taken()).toEqual(['Yard'])
    await renameTable('Yard', 'Big Yard')
    expect(await taken()).toEqual(['Big Yard'])
  })

  test('for an app installed before that was kept, a plainly named Table it can\'t be shown to have made counts as taken over', async ({ admin }) => {
    await createTable({ name: 'Yard', module: 'Places', columns: [text('title')] })
    // The sandbox is one transaction, so what was there before is dated by hand.
    await sql`update table_def set created_at = now() - interval '1 day' where name = 'Yard'`
    await install(admin, [await appFolder('storeroom', [table('storeroom.shelf'), table('Yard'), table('Crate')])], 'storeroom')
    await sql`update installed_app set adopted_tables = '[]' where name = 'storeroom'`
    await sql.unsafe(await readFile(resolve('migrations/0215_adopted_tables.sql'), 'utf8'))
    expect((await sql`select adopted_tables from installed_app where name = 'storeroom'`)[0].adopted_tables).toEqual(['Yard'])
  })
})

const SHELF = 'storeroom.shelf'
const ask = (admin: TestClient, body: Record<string, unknown>) => admin.post('/api/remove_app', body)
const rowsOf = async (relation: string, where = 'true') => Number((await sql.unsafe(`select count(*)::int as n from featherbase.${relation} where ${where}`))[0].n)

/** A made-up app of one Table with two rows, everything that can hang on a row, and everything set up around it. */
async function storeroom(admin: TestClient, extra: Record<string, unknown> = {}, more: { name: string }[] = [], files: Record<string, string> = {}) {
  const folder = await appFolder('storeroom', [table(SHELF), ...more], extra, files)
  await install(admin, [folder], 'storeroom')
  await save(admin, SHELF, { title: 'Bolts' })
  await save(admin, SHELF, { title: 'Nuts' })
  return folder
}
const upload = async (admin: TestClient, ref_table: string, ref_name: string) => {
  const form = new FormData()
  form.append('file', new File(['made-up bytes'], 'note.txt', { type: 'text/plain' }))
  form.append('ref_table', ref_table)
  form.append('ref_name', ref_name)
  const res = await admin.fetch('/api/upload_file', { method: 'POST', body: form })
  await expectStatus(res, 201)
  return (await res.json() as { file_url: string }).file_url
}

describe('who may remove an app, and which', () => {
  test('only a System Manager previews or removes one', async ({ admin, createUser }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    const { planId } = await preview(admin, 'storeroom')
    const colleague = await createUser({ roles: ['All'] })
    await expectRefused(colleague.post('/api/preview_app_removal', { name: 'storeroom' }), 403)
    await expectRefused(colleague.post('/api/remove_app', { name: 'storeroom', planId, confirm: 'storeroom' }), 403)
    expect(await rowsOf('installed_app', `name = 'storeroom'`)).toBe(1)
  })

  test('an app that is on, one that is not installed and a request that names none are refused', async ({ admin }) => {
    await storeroom(admin)
    await expectRefused(admin.post('/api/preview_app_removal', { name: 'storeroom' }), 409, 'Switch it off first')
    await expectRefused(ask(admin, { name: 'storeroom', planId: 'x', confirm: 'storeroom' }), 409, 'Switch it off first')
    await expectRefused(admin.post('/api/preview_app_removal', { name: 'nowhere' }), 404)
    await expectRefused(admin.post('/api/preview_app_removal', {}), 417)
    await expectRefused(ask(admin, { name: 'storeroom' }), 417)
  })

  test('an app with no code of its own is uninstalled as before', async ({ admin }) => {
    await admin.post('/api/install_app', { manifest: { name: 'plain-data' } })
    await expectRefused(admin.post('/api/preview_app_removal', { name: 'plain-data' }), 417, 'uninstalled')
    await admin.post('/api/uninstall_app', { name: 'plain-data' })
  })
})

describe('the preview', () => {
  test('says what goes and changes nothing', async ({ admin, createUser }) => {
    await storeroom(admin, { roles: ['Shelf Keeper'], permissions: [{ table: SHELF, role: 'Shelf Keeper', operations: { read: '*' } }] })
    await createUser({ roles: ['Shelf Keeper'] })
    await admin.post('/api/save_row', { table: 'Comment', row: { ref_table: SHELF, ref_name: '1', content: 'Low' } })
    await switchOff(admin, 'storeroom')
    const seen = await preview(admin, 'storeroom')
    expect(seen).toMatchObject({ name: 'storeroom', title: 'storeroom', version: '0.1.0', blockers: [],
      tables: [{ table: SHELF, label: 'shelf', rows: 2 }], roles: [{ role: 'Shelf Keeper', people: 1 }], jobs: [], changes: [], stays: [] })
    expect(counts(seen)).toMatchObject({ Comment: 1, Permission: 1, Role: 1 })
    expect(await preview(admin, 'storeroom')).toEqual(seen)
    await admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true })
    expect(await admin.get(`/api/table/${SHELF}/1`)).toMatchObject({ title: 'Bolts' })
    expect(await rowsOf('comment', `ref_table = '${SHELF}'`)).toBe(1)
    expect(await rowsOf('access_log', `operation = 'remove_app'`)).toBe(0)
  })

  test('is out of date once a row, a comment or the installation changed, even with the same counts', async ({ admin }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    const changes = [
      () => sql`update storeroom.shelf set title = 'Screws' where row_id = '1'`,
      () => sql`update storeroom.shelf set row_id = '9' where row_id = '2'`,
      () => sql`insert into comment (row_id, ref_table, ref_name, content) values ('late', ${SHELF}, '1', 'x')`,
      () => sql`update installed_app set package_version = '0.1.1' where name = 'storeroom'`,
    ]
    for (const change of changes) {
      const { planId } = await preview(admin, 'storeroom')
      await change()
      await expectRefused(ask(admin, { name: 'storeroom', planId, confirm: 'storeroom' }), 409, 'Preview it again')
    }
    expect(await rowsOf('installed_app', `name = 'storeroom'`)).toBe(1)
  })
})

describe('removing', () => {
  test('needs the exact name typed', async ({ admin }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    const { planId } = await preview(admin, 'storeroom')
    for (const confirm of ['', 'Storeroom', 'storeroom '])
      await expectRefused(ask(admin, { name: 'storeroom', planId, confirm }), 417, 'Type storeroom')
    expect(await rowsOf('installed_app', `name = 'storeroom'`)).toBe(1)
  })

  test('takes everything that hung on its rows and was set up around it, and nothing else', async ({ admin, createUser }) => {
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await save(admin, 'Garden', { title: 'Roses' })
    await storeroom(admin, { permissions: [{ table: SHELF, role: 'All', operations: { read: '*' } }, { table: 'Garden', role: 'All', operations: { read: '*' } }],
      settings: [{ name: 'greeting', required: false }] })
    const person = await createUser({ roles: ['All'] })
    const { row_id: me } = await person.get<{ row_id: string }>('/api/whoami').then((w) => (w as unknown as { user?: { row_id: string } }).user ?? w)
    // The same on a row of each Table, so what is about the other one is seen to stay.
    const bytes: Record<string, string> = {}
    for (const at of [SHELF, 'Garden']) {
      const said = await save(admin, 'Comment', { ref_table: at, ref_name: '1', content: 'Low' })
      bytes[at] = await upload(admin, at, '1')
      bytes[`${at} comment`] = await upload(admin, 'Comment', said.row_id)
      await admin.post('/api/tags', { table: at, row_id: '1', tag: 'check' })
      await sql`insert into starred_record (person, ref_table, ref_name, place) values (${me}, ${at}, '1', ${at === SHELF ? 1 : 2})`
      await sql`insert into conversation_follow (ref_table, ref_name, person, mode) values (${at}, '1', ${me}, 'Following')`
      await sql`insert into share ${sql({ row_id: `share-${at}`, share_table: at, share_name: '1', person: me } as never)}`
      await sql`insert into todo ${sql({ row_id: `todo-${at}`, ref_table: at, reference_name: '1', allocated_to: me, description: 'Count' } as never)}`
      await sql`insert into version ${sql({ row_id: `version-${at}`, ref_table: at, ref_name: '1', data: { changed: [] } } as never)}`
      await sql`insert into notification_log ${sql({ row_id: `note-${at}`, ref_table: at, ref_name: '1', for_user: me, subject: 'Low' } as never)}`
      await sql`insert into data_scope ${sql({ row_id: `scope-${at}`, person: me, allow_table: at, for_value: '1' } as never)}`
      await sql`insert into metadata_override ${sql({ row_id: `override-${at}`, table_name: at, property: 'label', value: 'Rack' } as never)}`
      await sql`insert into report ${sql({ row_id: `report-${at}`, ref_table: at } as never)}`
      await sql`insert into auto_email_report ${sql({ row_id: `mail-${at}`, report: `report-${at}` } as never)}`
      await sql`insert into webhook ${sql({ row_id: `hook-${at}`, webhook_table: at } as never)}`
      await sql`insert into background_job ${sql({ row_id: `job-${at}`, method: 'deliver_webhook', payload: { webhook: `hook-${at}` }, job_status: 'queued' } as never)}`
      await sql`insert into workflow ${sql({ row_id: `flow-${at}`, ref_table: at } as never)}`
      await sql`insert into workflow_transition ${sql({ row_id: `move-${at}`, parent: `flow-${at}`, parenttype: 'Workflow', parentfield: 'transitions' } as never)}`
      await sql`insert into saved_view ${sql({ row_id: `view-${at}`, ref_table: at, label: 'Mine' } as never)}`
      await sql`insert into user_settings ("user", table_name, settings) values (${me}, ${at}, '{}')`
      await sql`insert into user_event ${sql({ row_id: `event-${at}`, created_by: me, kind: 'row', ref_key: `row:${at}/1`, label: '1' } as never)}`
      await sql`insert into home_page_link ${sql({ row_id: `link-${at}`, parent: 'home', parenttype: 'Home Page', parentfield: 'links', label: at, link_to: at } as never)}`
    }
    for (const app of ['storeroom', 'other_app']) {
      await sql`insert into app_setting ${sql({ row_id: `setting-${app}`, app, setting: 'greeting', value: 'Hello' } as never)}`
      await sql`insert into access_request ${sql({ row_id: `request-${app}`, person: me, app, app_name: app } as never)}`
      await sql`insert into access_approval ${sql({ row_id: `approval-${app}`, person: me, app, app_name: app, approved_by: 'Administrator' } as never)}`
      await sql`insert into user_settings ("user", table_name, settings) values (${me}, ${`__app:${app}`}, '{}')`
      await sql`insert into dataset_miss ${sql({ row_id: `miss-${app}`, dataset: `${app}.stock` } as never)}`
    }
    await sql`insert into home_page ${sql({ row_id: 'home', module: 'Places', shortcuts: [{ label: 'Shelves', type: 'table', link_to: SHELF }, { label: 'Storeroom', type: 'url', link_to: '/storeroom/' }, { label: 'Garden', type: 'table', link_to: 'Garden' }] } as never)}`
    const around = async () => Promise.all(['tag', 'tag_link', 'starred_record', 'conversation_follow', 'comment', 'file'].map((r) => rowsOf(r, `ref_table = 'Garden'`)))
    const before = await around()
    await switchOff(admin, 'storeroom')
    const seen = await preview(admin, 'storeroom')
    expect(seen.blockers).toEqual([])
    const removed = await remove(admin, 'storeroom')
    expect(removed).toMatchObject({ name: 'storeroom', tables: seen.tables, goes: seen.goes })

    // Nothing of it is named anywhere but in the records of what was done, and in who was given access.
    const naming: string[] = []
    for (const c of await sql`select c.table_name, c.column_name from information_schema.columns c join information_schema.tables t using (table_schema, table_name)
        where c.table_schema = 'featherbase' and t.table_type = 'BASE TABLE' and c.data_type in ('text', 'character varying', 'jsonb') order by 1, 2`) {
      const [{ n }] = await sql`select count(*)::int as n from ${sql(`featherbase.${c.table_name}`)} where ${sql(String(c.column_name))}::text ~ 'storeroom'`
      if (n) naming.push(String(c.table_name))
    }
    expect([...new Set(naming)].filter((t) => !['access_log', 'activity_log', 'request_log', 'access_approval'].includes(t))).toEqual([])
    expect(await sql`select to_regnamespace('storeroom') as left`).toEqual([{ left: null }])

    // The other Table kept every one of the same things.
    for (const [relation, id] of [['share', 'share'], ['todo', 'todo'], ['version', 'version'], ['notification_log', 'note'], ['data_scope', 'scope'], ['metadata_override', 'override'],
      ['report', 'report'], ['auto_email_report', 'mail'], ['webhook', 'hook'], ['background_job', 'job'], ['workflow', 'flow'], ['workflow_transition', 'move'],
      ['saved_view', 'view'], ['user_event', 'event'], ['home_page_link', 'link']])
      expect([relation, (await sql`select row_id from ${sql(`featherbase.${relation}`)} where starts_with(row_id, ${`${id}-`}) order by 1`).map((r) => r.row_id)]).toEqual([relation, [`${id}-Garden`]])
    expect(await around()).toEqual(before)
    expect(before.every((n) => n > 0)).toBe(true)
    expect(await rowsOf('app_setting', `app = 'other_app'`)).toBe(1)
    expect((await sql`select shortcuts from home_page where row_id = 'home'`)[0].shortcuts).toEqual([{ label: 'Garden', type: 'table', link_to: 'Garden' }])
    await expectStatus(await admin.fetch(bytes[SHELF]), 404)
    await expectStatus(await admin.fetch(bytes[`${SHELF} comment`]), 404)
    await expectStatus(await admin.fetch(bytes.Garden), 200)
    await expectStatus(await admin.fetch(bytes['Garden comment']), 200)
    expect(await admin.get('/api/table/Garden/1')).toMatchObject({ title: 'Roses' })
  })

  test('is recorded: who, the rows each Table held, and who held its roles', async ({ admin, createUser }) => {
    await storeroom(admin, { roles: ['Shelf Keeper'] })
    await createUser({ roles: ['Shelf Keeper'] })
    await switchOff(admin, 'storeroom')
    await remove(admin, 'storeroom')
    const [entry] = await sql`select "user", reference_name, scope, snapshot from access_log where operation = 'remove_app' and reference_name = 'storeroom'`
    expect(entry).toMatchObject({ user: 'Administrator', reference_name: 'storeroom', scope: 'storeroom@0.1.0', snapshot: { tables: [{ table: SHELF, rows: 2 }] } })
    expect((entry.snapshot as { role_holders: Record<string, string[]> }).role_holders['Shelf Keeper']).toHaveLength(1)
    expect(await sql`select ref_table, scope from access_log where operation = 'delete_table' and ref_table = ${SHELF}`).toEqual([{ ref_table: SHELF, scope: 'removed with the app storeroom: 2 rows' }])
  })

  test('is all or nothing: a failure at the last step leaves everything, its stored files too', async ({ admin }) => {
    const folder = await storeroom(admin)
    const url = await upload(admin, SHELF, '1')
    await switchOff(admin, 'storeroom')
    const { planId } = await preview(admin, 'storeroom')
    await sql.unsafe(`create function pg_temp.broken() returns trigger language plpgsql as $$ begin raise exception 'made-up failure'; end $$;
      create trigger broken before insert on featherbase.access_log for each row when (new.operation = 'remove_app') execute function pg_temp.broken()`)
    await expectRefused(ask(admin, { name: 'storeroom', planId, confirm: 'storeroom' }), 500)
    await sql.unsafe('drop trigger broken on featherbase.access_log')
    await codeGone(folder)
    await admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true })
    expect(await admin.get(`/api/table/${SHELF}/1`)).toMatchObject({ title: 'Bolts' })
    await expectStatus(await admin.fetch(url), 200)
  })

  test('works for an app whose Tables were already deleted one by one', async ({ admin }) => {
    await storeroom(admin)
    await admin.delete(`/api/table_def/${SHELF}`)
    await switchOff(admin, 'storeroom')
    await codeGone()
    expect(await preview(admin, 'storeroom')).toMatchObject({ blockers: [], tables: [] })
    await remove(admin, 'storeroom')
    expect(await rowsOf('installed_app', `name = 'storeroom'`)).toBe(0)
  })

  test('works for a Table whose storage is already missing', async ({ admin }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    await sql.unsafe('drop table storeroom.shelf')
    expect((await preview(admin, 'storeroom')).tables).toEqual([{ table: SHELF, label: 'shelf', rows: 0 }])
    await remove(admin, 'storeroom')
    expect(await rowsOf('table_def', `name = '${SHELF}'`)).toBe(0)
  })

  test('removes line items and a settings Table, and lines kept in a shared line-item Table', async ({ admin }) => {
    await createTable({ name: 'Measure', kind: 'sub_table', module: 'Places', columns: [text('size')] })
    await install(admin, [await appFolder('storeroom', [
      table('storeroom.line', [text('item')], { kind: 'sub_table' }),
      table(SHELF, [text('title'), { column_name: 'lines', column_type: 'Sub-table', row_table: 'storeroom.line' }, { column_name: 'sizes', column_type: 'Sub-table', row_table: 'Measure' }]),
      table('Options', [text('motto')], { kind: 'settings' }),
    ], { entryTable: SHELF })], 'storeroom')
    await save(admin, SHELF, { title: 'Bolts', lines: [{ item: 'a' }, { item: 'b' }], sizes: [{ size: 'M4' }] })
    await sql`insert into single_value ${sql({ table_name: 'Options', field: 'motto', value: 'Tidy' } as never)}`
    const [line] = await sql`select row_id from featherbase.measure`
    await sql`insert into comment (row_id, ref_table, ref_name, content) values ('on-line', 'Measure', ${line.row_id}, 'x')`
    await sql`insert into featherbase.measure (row_id, parent, parenttype, parentfield, size) values ('kept', '1', 'Elsewhere', 'sizes', 'M5')`
    await switchOff(admin, 'storeroom')
    const seen = await preview(admin, 'storeroom')
    expect(seen.tables.map((t) => [t.table, t.rows])).toEqual([['Options', 0], ['storeroom.line', 2], [SHELF, 1]])
    expect(counts(seen)).toMatchObject({ Measure: 1, Setting: 1, Comment: 1 })
    await remove(admin, 'storeroom')
    expect(await sql`select row_id from featherbase.measure`).toEqual([{ row_id: 'kept' }])
    expect(await rowsOf('single_value', `table_name = 'Options'`)).toBe(0)
  })

  test('its jobs, their queue and their runs go, and none of its code is left running here', async ({ admin }) => {
    const manifest = { server: 'server.mjs', jobs: [{ name: 'tidy', title: 'Tidy the Shelves', cadence: 'daily', description: 'Tidies' }] }
    await storeroom(admin, manifest, [], { 'server.mjs': `export const platformVersion = '2026-10'\nexport const actions = {}\nexport const reads = {}\nexport const jobs = { async tidy(ctx) { ctx.setResult('tidied') } }\n` })
    await sql`insert into background_job ${sql({ row_id: 'old', method: 'storeroom.tidy', payload: {}, job_status: 'failed' } as never)}`
    await sql`insert into background_job ${sql({ row_id: 'crashed', method: 'storeroom.tidy', payload: {}, job_status: 'running' } as never)}`
    await sql`insert into job_execution ${sql({ row_id: 'run', job: 'old', method: 'storeroom.tidy', attempt: 1, outcome: 'error', started_at: new Date() } as never)}`
    await switchOff(admin, 'storeroom')
    expect((await preview(admin, 'storeroom')).jobs).toEqual(['Tidy the Shelves'])
    await remove(admin, 'storeroom')
    for (const relation of ['scheduled_job', 'background_job', 'job_execution']) expect(await rowsOf(relation, `method ~ 'storeroom'`)).toBe(0)
    expect(activeApps.has('storeroom')).toBe(false)
    await expectRefused(admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true }), 417)
  })
})

const tableOpens = (name: string) => ({ table: 'Table', row: name, name, canOpen: true })

describe('what stands in the way is named, and nothing is removed', () => {
  test('a view, a hand-made link, a list of allowed Tables, a setting, a sync and something made in the database', async ({ admin }) => {
    await storeroom(admin)
    await createView({ name: 'Low Shelves', kind: 'view', view_of: SHELF, view_filters: [['title', '=', 'Bolts']] })
    await createTable({ name: 'Order', module: 'Places', columns: [link('shelf', SHELF)] })
    await createTable({ name: 'Memo', module: 'Places', columns: [{ column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table', choices: SHELF }] })
    await createTable({ name: 'Choices', kind: 'settings', module: 'Places', columns: [{ column_name: 'main', column_type: 'Reference', reference_table: 'Table' }] })
    await sql`insert into single_value ${sql({ table_name: 'Choices', field: 'main', value: SHELF } as never)}`
    await sql.unsafe('create view featherbase.made_by_hand as select * from storeroom.shelf')
    await switchOff(admin, 'storeroom')
    const { blockers, planId } = await preview(admin, 'storeroom')
    expect(blockers.map(said)).toEqual([
      'The view Low Shelves is based on storeroom.shelf. Delete that view first',
      'Order.shelf links to storeroom.shelf. Remove that link first',
      'Memo.about may link to storeroom.shelf. Take storeroom.shelf off its list first',
      'The setting main of Choices names storeroom.shelf. Change that setting first',
      expect.stringContaining('made_by_hand, made in the database itself, stands on one of its Tables'),
    ])
    await expectRefused(ask(admin, { name: 'storeroom', planId, confirm: 'storeroom' }), 409, 'Order.shelf links to storeroom.shelf')
    expect(await rowsOf('table_def', `name = '${SHELF}'`)).toBe(1)
    expect(Number((await sql`select count(*)::int as n from storeroom.shelf`)[0].n)).toBe(2)
    // Each record that stays is named as one, so a screen can link it.
    expect(blockers.map((words) => words.flatMap((part) => typeof part === 'string' ? [] : [part.record]))).toEqual([
      [tableOpens('Low Shelves')], [tableOpens('Order')], [tableOpens('Memo')], [tableOpens('Choices')], []])
  })

  test('what an app that is off holds is named as one that does not open', async ({ admin }) => {
    await install(admin, [await appFolder('storeroom', [table(SHELF)]), await appFolder('visits', [table('visits.visit', [text('title'), link('shelf', SHELF)])])], 'storeroom', 'visits')
    await switchOff(admin, 'storeroom')
    const shown = (canOpen: boolean) => [[{ record: { table: 'Table', row: 'visits.visit', name: 'visits.visit', canOpen } },
      '.shelf (the app visits) links to storeroom.shelf. Remove that link first']]
    expect((await preview(admin, 'storeroom')).blockers).toEqual(shown(true))
    await switchOff(admin, 'visits')
    expect((await preview(admin, 'storeroom')).blockers).toEqual(shown(false))
  })

  test('each can be cleared while the app is off and its code is gone, and then it is removed', async ({ admin }) => {
    await storeroom(admin)
    await createView({ name: 'Low Shelves', kind: 'view', view_of: SHELF, view_filters: [['title', '=', 'Bolts']] })
    await createTable({ name: 'Order', module: 'Places', columns: [text('title'), link('shelf', SHELF)] })
    await createTable({ name: 'Memo', module: 'Places', columns: [{ column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table', choices: `${SHELF}\nOrder` }] })
    await switchOff(admin, 'storeroom')
    await codeGone()
    invalidateMeta()
    expect((await preview(admin, 'storeroom')).blockers).toHaveLength(3)
    await admin.delete('/api/table_def/Low%20Shelves')
    await admin.put('/api/table_def/Order', { name: 'Order', columns: [text('title')], remove_columns: ['shelf'] })
    await admin.put('/api/table_def/Memo', { name: 'Memo', columns: [{ column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table', choices: 'Order' }] })
    expect((await preview(admin, 'storeroom')).blockers).toEqual([])
    await remove(admin, 'storeroom')
  })

  test("someone's deeper access that rests on a grant the app made", async ({ admin }) => {
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await storeroom(admin, { permissions: [{ table: 'Garden', role: 'All', operations: { read: '*' } }] })
    const [{ row_id }] = await sql`select row_id from permission where owner_app = 'storeroom' and ref_table = 'Garden'`
    await grantRole(admin, { role: 'Gardener', table: 'Garden', can_read: true })
    await sql`update permission set requires_permission = ${row_id} where role = 'Gardener'`
    await switchOff(admin, 'storeroom')
    expect((await preview(admin, 'storeroom')).blockers.map(said)).toEqual(['The access of Gardener on Garden depends on a grant this app made. Remove that access first'])
  })
})

describe('what stays', () => {
  test("another app's record that pointed at a removed row stays, opens, and points nowhere", async ({ admin }) => {
    await createTable({ name: 'Memo', module: 'Places', columns: [text('title'), { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }] })
    await storeroom(admin)
    const memo = await save(admin, 'Memo', { title: 'Order more', about_table: SHELF, about: '1' })
    await switchOff(admin, 'storeroom')
    const seen = await preview(admin, 'storeroom')
    expect(seen).toMatchObject({ blockers: [], changes: [{ table: 'Memo', column: 'about', rows: 1, becomes: 'empty' }] })
    expect((await sql`select about from featherbase.memo`)[0].about).toBe('1')
    await remove(admin, 'storeroom')
    const opened = await admin.get<{ row_id: string; updated_at: string }>(`/api/table/Memo/${memo.row_id}`)
    expect(opened).toMatchObject({ title: 'Order more', about_table: null, about: null })
    expect(await save(admin, 'Memo', { row_id: opened.row_id, updated_at: opened.updated_at, title: 'Ordered' })).toMatchObject({ title: 'Ordered', about: null })
  })

  // #1764 lets a record keep its link while the linked app is off. Once that app is removed there is no row left to
  // link to, so the link is cleared by the removal itself, or the removal is refused.
  test("another app's record that kept its link while this app was off can be opened and saved after the removal", async ({ admin }) => {
    const memo = table('visits.memo', [text('title'), { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }])
    const visits = await appFolder('visits', [memo])
    const store = await storeroom(admin)
    await install(admin, [visits, store], 'visits')
    const change = async (title: string) => {
      const { row_id, updated_at } = await admin.get<{ row_id: string; updated_at: string }>('/api/table/visits.memo/1')
      return save(admin, 'visits.memo', { row_id, updated_at, title })
    }
    await save(admin, 'visits.memo', { title: 'Order more', about_table: SHELF, about: '1' })
    await switchOff(admin, 'storeroom')
    await codeGone(visits)
    expect(await change('While it is off')).toMatchObject({ about_table: SHELF, about: '1' })
    // While the other app is off as well, nobody may change its record, so the removal waits.
    await switchOff(admin, 'visits')
    expect((await preview(admin, 'storeroom')).blockers.map(said)).toEqual([expect.stringContaining("visits.memo 1 points at one of its Tables and can't be cleared: App visits is disabled")])
    await admin.post('/api/set_app_enabled', { name: 'visits', enabled: true })
    await remove(admin, 'storeroom')
    expect(await change('After the removal')).toMatchObject({ title: 'After the removal', about_table: null, about: null })
  })

  test('one whose own rules refuse the change, or that is private, stops the removal instead', async ({ admin }) => {
    const about = [{ column_name: 'about_table', column_type: 'Reference', reference_table: 'Table', reqd: true }, { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }]
    await createTable({ name: 'Memo', module: 'Places', columns: about })
    await createTable({ name: 'Memo Line', kind: 'sub_table', module: 'Places', columns: about })
    await storeroom(admin)
    const memo = await save(admin, 'Memo', { about_table: SHELF, about: '1' })
    await sql`insert into featherbase.memo_line (row_id, parent, parenttype, parentfield, about_table, about) values ('l1', '1', 'X', 'lines', ${SHELF}, '1')`
    await switchOff(admin, 'storeroom')
    const { blockers } = await preview(admin, 'storeroom')
    expect(blockers.map(said)).toEqual([expect.stringContaining(`Memo ${memo.row_id} points at one of its Tables and can't be cleared`), expect.stringContaining('1 row of Memo Line name')])
  })

  test('a Table it took over keeps its rows and grants, and its link to a removed Table becomes text', async ({ admin }) => {
    await createTable({ name: 'Yard', module: 'Places', columns: [text('title')] })
    await save(admin, 'Yard', { title: 'North' })
    await grantRole(admin, { role: 'Yard Reader', table: 'Yard', can_read: true })
    await install(admin, [await appFolder('storeroom', [table(SHELF), table('storeroom.line', [text('item')], { kind: 'sub_table' }), table('Crate'),
      table('Yard', [text('title'), link('shelf', SHELF), { column_name: 'lines', column_type: 'Sub-table', row_table: 'storeroom.line' }])])], 'storeroom')
    await save(admin, SHELF, { title: 'Bolts' })
    await save(admin, 'Yard', { title: 'South', shelf: '1', lines: [{ item: 'a' }] })
    // The app moved it into its own section, which someone has named since.
    await sql`update home_page set label = 'Outdoors' where module = 'Storeroom'`
    await switchOff(admin, 'storeroom')
    await codeGone()
    const seen = await preview(admin, 'storeroom')
    expect(seen).toMatchObject({ blockers: [], changes: [{ table: 'Yard', column: 'lines', becomes: 'gone' }, { table: 'Yard', column: 'shelf', rows: 1, becomes: 'text' }],
      stays: [{ what: 'Yard', why: 'The app took it over. It keeps its rows, is an ordinary Table again, and stays under Outdoors in the sidebar' }] })
    expect(seen.tables.map((t) => t.table)).toEqual(['Crate', 'storeroom.line', SHELF])
    await remove(admin, 'storeroom')
    expect(await admin.get('/api/table/Yard/2')).toMatchObject({ title: 'South', shelf: '1' })
    const { updated_at } = await admin.get<{ updated_at: string }>('/api/table/Yard/2')
    expect(await save(admin, 'Yard', { row_id: '2', updated_at, title: 'South-west' })).toMatchObject({ title: 'South-west', shelf: '1' })
    expect(await rowsOf('permission', `role = 'Yard Reader'`)).toBe(1)
    expect((await sql`select h.label from home_page_link l join home_page h on h.row_id = l.parent where l.link_to = 'Yard' and h.module = 'Storeroom'`)).toEqual([{ label: 'Outdoors' }])
    await save(admin, 'Yard', { title: 'East', shelf: 'anything' })
    await admin.delete('/api/table_def/Yard')
  })

  test('a Data Scope that such a link narrows by stops the removal, so nobody sees more', async ({ admin, createUser }) => {
    await createTable({ name: 'Yard', module: 'Places', columns: [text('title')] })
    await install(admin, [await appFolder('storeroom', [table(SHELF), table('Yard', [text('title'), link('shelf', SHELF)])])], 'storeroom')
    await createUser({ roles: ['All'] })
    const [{ row_id: person }] = await sql`select row_id from person where coalesce(built_in, false) = false order by created_at desc limit 1`
    await sql`insert into data_scope ${sql({ row_id: 'scope', person, allow_table: SHELF, for_value: '1' } as never)}`
    await switchOff(admin, 'storeroom')
    expect((await preview(admin, 'storeroom')).blockers.map(said)).toEqual(['A Data Scope on storeroom.shelf limits what someone sees of Yard. Change that Data Scope first'])
  })

  test('a role it created stays while anything else uses it, and says what', async ({ admin }) => {
    const roles = ['By Grant', 'By App', 'By Setting', 'By Page', 'By Choice', 'By Policy', 'Unused']
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await createTable({ name: 'Choices', kind: 'settings', module: 'Places', columns: [link('keeper', 'Role')] })
    const old = await storeroom(admin, { roles })
    await install(admin, [old, await appFolder('stockroom', [table('stockroom.shelf')], { roles: ['By App'] })], 'stockroom')
    await grantRole(admin, { role: 'By Grant', table: 'Garden', can_read: true })
    await sql`insert into app_setting ${sql({ row_id: 's', app: 'stockroom', setting: 'keepers', value: 'By Setting, All' } as never)}`
    await sql`insert into home_page_role ${sql({ row_id: 'r', parent: 'home', parenttype: 'Home Page', parentfield: 'roles', role: 'By Page' } as never)}`
    await sql`insert into single_value ${sql({ table_name: 'Choices', field: 'keeper', value: 'By Choice' } as never)}`
    await sql`update table_def set access_policy = ${sql.json({ kind: 'made-up', roles: ['By Policy'] })} where name = 'Garden'`
    await switchOff(admin, 'storeroom')
    const seen = await preview(admin, 'storeroom')
    expect(seen.roles).toEqual([{ role: 'Unused', people: 0 }])
    expect(seen.stays).toEqual([
      { what: 'The role By Grant', why: 'Permission uses it' }, { what: 'The role By App', why: 'The app stockroom uses it too' },
      { what: 'The role By Setting', why: 'A setting of the app stockroom names it' }, { what: 'The role By Page', why: 'Home Page Role uses it' },
      { what: 'The role By Choice', why: 'Choices uses it' }, { what: 'The role By Policy', why: 'Who may see Garden depends on it' },
    ])
  })

  test('something else in its database schema stays, with the schema', async ({ admin }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    await sql.unsafe('create type storeroom.made_by_hand as enum ()')
    expect((await preview(admin, 'storeroom')).stays).toEqual([{ what: 'The database schema storeroom', why: expect.any(String) }])
    await remove(admin, 'storeroom')
    expect((await sql`select to_regtype('storeroom.made_by_hand')::text as kept`)[0].kept).toBe('storeroom.made_by_hand')
  })
})

describe('beside another retired app', () => {
  // Each app's Tables link to each other, most are empty, and one role is its own.
  const assets = (app: string, role: string) => appFolder(app, [
    table(`${app}.check`, [text('note'), link('item', `${app}.item`)], { kind: 'sub_table' }),
    table(`${app}.item`, [text('title'), link('place', `${app}.place`), { column_name: 'checks', column_type: 'Sub-table', row_table: `${app}.check` }]),
    table(`${app}.place`, [text('title'), link('main_item', `${app}.item`)]),
    ...['loan', 'repair', 'count'].map((t) => table(`${app}.${t}`, [link('item', `${app}.item`)])),
  ], { entryTable: `${app}.item`, roles: [role], permissions: [{ table: `${app}.item`, role, operations: { read: '*' } }] })

  /** Everything the instance keeps about an app and its Tables, row for row. */
  async function everything(app: string) {
    const kept: Record<string, unknown> = {}
    for (const t of await sql`select table_schema, table_name from information_schema.tables where table_type = 'BASE TABLE' and table_schema = any(${['featherbase', app]}) order by 1, 2`) {
      const rows = (await sql`select t::text as row from ${sql(`${t.table_schema}.${t.table_name}`)} t order by 1`).map((r) => String(r.row))
        .filter((row) => t.table_schema === app || row.includes(app) || row.includes('Tool Keeper'))
      if ((rows.length || t.table_schema === app) && !/_log$/.test(String(t.table_name))) kept[`${t.table_schema}.${t.table_name}`] = rows
    }
    return kept
  }

  test('one goes, its Tables linking to each other, and the other is left exactly as it was', async ({ admin, createUser }) => {
    await install(admin, [await assets('old_assets', 'Asset Keeper'), await assets('old_tools', 'Tool Keeper')], 'old_assets', 'old_tools')
    const keeper = await createUser({ roles: ['Asset Keeper', 'Tool Keeper'] })
    for (const app of ['old_assets', 'old_tools']) {
      await save(admin, `${app}.place`, { title: 'North' })
      await save(admin, `${app}.item`, { title: 'Ladder', place: '1', checks: [{ note: 'ok' }] })
      await sql`update ${sql(`${app}.place`)} set main_item = '1'`
      await sql`update ${sql(`${app}.check`)} set item = '1'`
      await save(admin, 'Comment', { ref_table: `${app}.item`, ref_name: '1', content: 'Worn' })
      await switchOff(admin, app)
    }
    await codeGone()
    const before = await everything('old_tools')
    expect(Object.keys(before)).toEqual(expect.arrayContaining(['featherbase.installed_app', 'featherbase.permission', 'featherbase.role', 'featherbase.comment', 'old_tools.item', 'old_tools.loan']))
    const seen = await preview(admin, 'old_assets')
    expect(seen).toMatchObject({ blockers: [], changes: [], stays: [], roles: [{ role: 'Asset Keeper', people: 1 }] })
    expect(seen.tables.map((t) => [t.label, t.rows])).toEqual([['check', 1], ['count', 0], ['item', 1], ['loan', 0], ['place', 1], ['repair', 0]])
    await remove(admin, 'old_assets')
    expect(await everything('old_tools')).toEqual(before)
    expect(await sql`select to_regnamespace('old_assets') as left`).toEqual([{ left: null }])
    expect((await sql`select role from has_role where parent = ${keeper.user} and role ~ 'Keeper'`).map((r) => r.role)).toEqual(['Tool Keeper'])
    // The other can go the same way.
    await remove(admin, 'old_tools')
    expect(await rowsOf('installed_app', `name like 'old_%'`)).toBe(0)
  })
})

describe('what else is at work', () => {
  const warehouse = new Warehouse('fb1765_removal')
  const other = postgres(process.env.DATABASE_URL!, { max: 1 })
  beforeAll(() => warehouse.create())
  afterEach(removeFolders)
  afterAll(async () => { await warehouse.drop(); await other.end() })

  test('its read-only copies go with their loads, but not while one is loading', async ({ admin }) => {
    await installCopies(admin, await writeApp([forecastLines(warehouse.schema)]))
    await switchOff(admin, COPIES)
    // The load's own lock, held by another connection as a running load holds it.
    await other`select pg_advisory_lock(hashtext(${`dataset-load:${LINES}`}))`
    try {
      expect((await preview(admin, COPIES)).blockers.map(said)).toEqual([`${LINES} is being loaded now. Try again when that has finished`])
    } finally {
      await other`select pg_advisory_unlock_all()`
    }
    await warehouse.publish('Dec-1', [['Dec-1', 'LKS', 'GJ01', '2026-12-01', '1000.00']])
    await admin.post('/api/set_app_enabled', { name: COPIES, enabled: true })
    expect(await load(LINES)).toMatchObject({ status: 'loaded' })
    await switchOff(admin, COPIES)
    expect((await preview(admin, COPIES)).tables).toContainEqual({ table: LINES, label: expect.any(String), rows: 1 })
    await remove(admin, COPIES)
    expect(await rowsOf('table_copy')).toBe(0)
    expect(await rowsOf('scheduled_job', `method ~ 'copyproof' or row_id ~ 'copyproof'`)).toBe(0)
    expect(await sql`select to_regnamespace(${COPIES}) as left`).toEqual([{ left: null }])
  })

  test('#2031: a load of datasets that switch together stops the removal too', async ({ admin }) => {
    await installCopies(admin, await writeApp([forecastLines(warehouse.schema, { set: 'daily' }), dailySales(warehouse.schema, { set: 'daily' })]))
    await switchOff(admin, COPIES)
    await other`select pg_advisory_lock(hashtext(${loadLock(LINES)}))`
    try {
      expect((await preview(admin, COPIES)).blockers.map(said)).toEqual([LINES, SALES].map((t) => `${t} is being loaded now. Try again when that has finished`))
    } finally {
      await other`select pg_advisory_unlock_all()`
    }
  })

  test('a removal waits for the requests that are running', async ({ admin }) => {
    await storeroom(admin)
    await switchOff(admin, 'storeroom')
    await other`select pg_advisory_lock_shared(296, 1)`
    let done = false
    const removal = remove(admin, 'storeroom').then(() => { done = true })
    try {
      await new Promise((r) => setTimeout(r, 300))
      expect(done).toBe(false)
    } finally {
      await other`select pg_advisory_unlock_all()`
    }
    await removal
    expect(done).toBe(true)
  })

  test('a copy kept in step with one of its Tables stops the removal', async ({ admin }) => {
    await createTable({ name: 'Shelf Copy', module: 'Places', columns: [text('title')] })
    await storeroom(admin)
    await sql`insert into featherbase.table_copy (target_table, mode, query) values ('Shelf Copy', 'read_only', 'select 1')`
    await sql`insert into featherbase.master_sync (copied_table, rule, updated_by) values ('Shelf Copy', ${sql.json({ master_table: SHELF })}, 'Administrator')`
    await switchOff(admin, 'storeroom')
    expect((await preview(admin, 'storeroom')).blockers.map(said)).toEqual(['Shelf Copy is kept in step with one of its Tables. End that sync first'])
  })
})

test('Tickets: a comment that became a ticket stays, and no longer names one', async ({ admin, createUser }) => {
  await discoverPackages([TICKETS_DIRECTORY])
  await admin.post('/api/install_app', { name: 'tickets' })
  const w = await conversationWorld(admin, createUser)
  const comment = await say(w.asha, w.lakeside, 'The light is out')
  await pinned(w.ravi).post(`/api/comments/${comment}/ticket`, { title: 'The light is out' })
  await sql`insert into motherduck_account ${sql({ row_id: 'md', username: 'made-up', review_ticket: '1' } as never)}`
  await switchOff(admin, 'tickets')
  expect((await preview(admin, 'tickets')).blockers).toEqual([])
  await remove(admin, 'tickets')
  expect(await rowsOf('comment', `row_id = '${comment}'`)).toBe(1)
  expect(await rowsOf('comment_ticket')).toBe(0)
  expect((await sql`select review_ticket from motherduck_account where row_id = 'md'`)[0].review_ticket).toBeNull()
})
