// #1751, #1704: a file remembers the column it was put in, so a restricted column covers it after it has left the
// column too: replaced, cleared, its sub-table line deleted, or chosen on a form that was never saved. Who may read
// the column is asked wherever the file is: the record's list, its address, and the File Table.
import { describe, expect, onTestFinished } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { rememberFilesHeldNow } from '../migrations/0227_file_column'
import { sql } from '../src/db'
import { deleteStored } from '../src/storage'
import { tableRelation } from '../src/table-engine'
import { test } from './pg-test'
import { expectStatus, grantRole, makeTable } from './fixtures'
import { actAsWorld, exit, removeActAsApps, start } from './act-as-app'

const STAFF = 'Fc Staff'
const LINE = 'Fc Staff Line'
type Saved = { row_id: string; updated_at: string; lines: { row_id: string }[] }

const upload = (as: TestClient, name: string, fields: Record<string, string>) => {
  const form = new FormData()
  form.append('file', new File([`${name} bytes`], name, { type: 'text/plain' }))
  form.append('is_private', '1')
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  return as.fetch('/api/upload_file', { method: 'POST', body: form })
}
async function uploaded(...sent: Parameters<typeof upload>) {
  const response = await upload(...sent)
  await expectStatus(response, 201)
  const { file_url } = (await response.json()) as { file_url: string }
  onTestFinished(() => deleteStored(file_url).catch(() => {}))
  return file_url
}

/** A manager reads every column; a clerk may change the record, and read the File Table, but not the restricted columns. */
async function world(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: LINE, kind: 'sub_table', columns: ['note', 'photo:Attach', { column_name: 'slip', column_type: 'Attach', tier: 'restricted' }] })
  await makeTable(admin, { name: STAFF, columns: ['title', 'photo:Attach', { column_name: 'payslip', column_type: 'Attach', tier: 'restricted' },
    { column_name: 'lines', column_type: 'Sub-table', row_table: LINE }] })
  for (const role of ['Fc Manager', 'Fc Clerk']) {
    await grantRole(admin, { role, table: STAFF, can_read: true, can_write: true, can_create: true })
    await grantRole(admin, { role, table: 'File', can_read: true, can_create: true, can_delete: true })
  }
  await grantRole(admin, { role: 'Fc Manager', table: LINE, can_read: true })
  await grantRole(admin, { role: 'Fc Manager', table: STAFF, tier: 'restricted', can_read: true, can_write: true, can_create: true })
  return {
    manager: await createUser({ email: 'fc-manager@example.test', roles: ['Fc Manager'] }),
    clerk: await createUser({ email: 'fc-clerk@example.test', roles: ['Fc Clerk'] }),
  }
}

const save = (as: TestClient, row: Record<string, unknown>) => as.post<Saved>('/api/save_row', { table: STAFF, row: { title: 'Asha', ...row } })
const change = (as: TestClient, saved: Saved, values: Record<string, unknown>) => save(as, { row_id: saved.row_id, updated_at: saved.updated_at, ...values })
const listed = async (as: TestClient, id: string) =>
  (await as.get<{ files: { file_url: string }[] }>(`/api/files/${encodeURIComponent(STAFF)}/${id}`)).files.map((file) => file.file_url)
const inFileTable = async (as: TestClient, url: string) =>
  (await as.get<{ data: unknown[] }>(`/api/table/File?${new URLSearchParams({ filters: JSON.stringify([['file_url', '=', url]]) })}`)).data.length
const signed = (as: TestClient, url: string) => as.fetch(`/api/signed_url?file_url=${encodeURIComponent(url)}`)

type Definition = { columns: { column_name: string }[] }
const definition = (admin: TestClient, table: string) => admin.get<Definition>(`/api/table/${encodeURIComponent(table)}:meta`)
const takeOff = async (admin: TestClient, table: string, column: string) => {
  const { columns } = await definition(admin, table)
  await admin.put(`/api/table_def/${encodeURIComponent(table)}`, { name: table, columns: columns.filter((c) => c.column_name !== column), remove_columns: [column], ...(table === LINE ? { kind: 'sub_table' } : {}) })
}
const addFileColumn = async (admin: TestClient, table: string, column: string) => {
  const { columns } = await definition(admin, table)
  await admin.put(`/api/table_def/${encodeURIComponent(table)}`, { name: table, columns: [...columns, { column_name: column, column_type: 'Attach' }] })
}

/** Everywhere a file can be reached: closed to the clerk, open to the manager. */
async function closedToTheClerk(id: string, url: string, { manager, clerk }: Awaited<ReturnType<typeof world>>) {
  const [{ row_id }] = (await sql`select row_id from file where file_url = ${url}`) as unknown as [{ row_id: string }]
  expect(await listed(manager, id)).toContain(url)
  await expectStatus(await manager.fetch(url), 200)
  expect(await inFileTable(manager, url)).toBe(1)
  expect(await listed(clerk, id)).not.toContain(url)
  await expectStatus(await clerk.fetch(url), 403)
  await expectStatus(await signed(clerk, url), 403)
  expect(await inFileTable(clerk, url)).toBe(0)
  await expectStatus(await clerk.fetch(`/api/table/File/${row_id}`), 403)
  await expectStatus(await clerk.fetch(`/api/table/File/${row_id}`, { method: 'DELETE' }), 403)
}

describe('a file that left a restricted column stays with those who may read the column', () => {
  test('replaced, then cleared', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const first = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const second = await uploaded(people.manager, 'july.txt', { ref_table: STAFF })
    let saved = await save(people.manager, { payslip: first })
    await closedToTheClerk(saved.row_id, first, people)
    saved = await change(people.manager, saved, { payslip: second })
    await closedToTheClerk(saved.row_id, first, people)
    saved = await change(people.manager, saved, { payslip: null })
    await closedToTheClerk(saved.row_id, second, people)
  })

  test('chosen on a saved record and never saved', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const saved = await save(people.manager, {})
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF, ref_name: saved.row_id, ref_column: 'payslip' })
    await closedToTheClerk(saved.row_id, url, people)
  })

  test('in a sub-table line that was deleted', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: LINE, ref_column: 'slip' })
    const saved = await save(people.manager, { lines: [{ note: 'a', slip: url }] })
    await closedToTheClerk(saved.row_id, url, people)
    await change(people.manager, saved, { lines: [] })
    await closedToTheClerk(saved.row_id, url, people)
  })

  test('chosen on a saved line and never saved', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const saved = await save(people.manager, { lines: [{ note: 'a' }] })
    const url = await uploaded(people.manager, 'june.txt', { ref_table: LINE, ref_name: saved.lines[0]!.row_id, ref_column: 'slip' })
    await expectStatus(await people.manager.fetch(url), 200)
    await expectStatus(await people.clerk.fetch(url), 403)
  })

  test('stored before files remembered their column: the next save remembers it, and until then its column still covers it', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const saved = await save(people.manager, { payslip: url })
    await sql`update file set ref_column = null where file_url = ${url}`
    expect(await listed(people.clerk, saved.row_id)).toEqual([])
    await expectStatus(await people.clerk.fetch(url), 403)
    await change(people.manager, saved, { payslip: null })
    await closedToTheClerk(saved.row_id, url, people)
  })

  test('chosen on a new record that is not saved yet', async ({ admin, createUser }) => {
    const { manager, clerk } = await world(admin, createUser)
    const slip = await uploaded(manager, 'june.txt', { ref_table: STAFF, ref_column: 'payslip' })
    const photo = await uploaded(manager, 'photo.txt', { ref_table: STAFF, ref_column: 'photo' })
    const [{ row_id }] = (await sql`select row_id from file where file_url = ${slip}`) as unknown as [{ row_id: string }]
    expect(await inFileTable(clerk, slip)).toBe(0)
    await expectStatus(await clerk.fetch(slip), 403)
    await expectStatus(await clerk.fetch(`/api/table/File/${row_id}`), 403)
    await expectStatus(await manager.fetch(slip), 200)
    expect(await inFileTable(manager, slip)).toBe(1)
    await expectStatus(await clerk.fetch(photo), 200)
    expect(await inFileTable(clerk, photo)).toBe(1)
  })

  test('held in a column when files began to remember it: every one of them, a restricted column first', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const own = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const line = await uploaded(people.manager, 'line.txt', { ref_table: LINE })
    const photo = await uploaded(people.manager, 'photo.txt', { ref_table: STAFF })
    const saved = await save(people.manager, { photo, payslip: own, lines: [{ photo: line, slip: line }] })
    await sql`update ${sql(await tableRelation(STAFF))} set photo = ${own} where row_id = ${saved.row_id}`
    const loose = await uploaded(people.manager, 'loose.txt', { ref_table: STAFF, ref_name: saved.row_id })
    await sql`update file set ref_column = null where file_url in ${sql([own, line, photo, loose])}`
    await rememberFilesHeldNow()
    const kept = await sql`select file_url, ref_column from file where file_url in ${sql([own, line, photo, loose])}`
    expect(Object.fromEntries(kept.map((file) => [file.file_url, file.ref_column]))).toEqual({ [own]: 'payslip', [line]: 'lines.slip', [photo]: null, [loose]: null })
    for (const url of [own, line]) await closedToTheClerk(saved.row_id, url, people)
  })

  test('its column renamed, or taken off the Table', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const own = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const line = await uploaded(people.manager, 'line.txt', { ref_table: LINE })
    const saved = await save(people.manager, { payslip: own, lines: [{ slip: line }] })
    await admin.post(`/api/table_def/${encodeURIComponent(STAFF)}/rename_column`, { from: 'payslip', to: 'pay_slip' })
    await admin.post(`/api/table_def/${encodeURIComponent(STAFF)}/rename_column`, { from: 'lines', to: 'months' })
    await admin.post(`/api/table_def/${encodeURIComponent(LINE)}/rename_column`, { from: 'slip', to: 'paper' })
    expect(await sql`select file_url, ref_column from file where file_url in ${sql([own, line])} order by ref_column`).toEqual([
      { file_url: line, ref_column: 'months.paper' }, { file_url: own, ref_column: 'pay_slip' }])
    for (const url of [own, line]) await closedToTheClerk(saved.row_id, url, people)
    // Taken off the Table, nobody can say who might read it but a System Manager, and a new open column of the old name
    // opens nothing.
    await takeOff(admin, STAFF, 'pay_slip')
    await takeOff(admin, LINE, 'paper')
    await addFileColumn(admin, STAFF, 'pay_slip')
    const manager = await createUser({ email: 'fc-system@example.test', roles: ['System Manager'] })
    for (const url of [own, line]) await closedToTheClerk(saved.row_id, url, { ...people, manager })
  })
})

describe('what is not covered stays as open as the record', () => {
  test('a file from an open column, one put on the record itself, and a shared record', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const photo = await uploaded(people.manager, 'photo.txt', { ref_table: STAFF, ref_column: 'photo' })
    const slip = await uploaded(people.manager, 'slip.txt', { ref_table: STAFF, ref_column: 'payslip' })
    const saved = await save(people.manager, { photo, payslip: slip })
    const loose = await uploaded(people.manager, 'loose.txt', { ref_table: STAFF, ref_name: saved.row_id })
    await change(people.manager, saved, { photo: null })
    expect((await listed(people.clerk, saved.row_id)).sort()).toEqual([photo, loose].sort())
    for (const url of [photo, loose]) {
      await expectStatus(await people.clerk.fetch(url), 200)
      expect(await inFileTable(people.clerk, url)).toBe(1)
    }
    // A share shows every column, so it shows every column's files.
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: STAFF, share_name: saved.row_id, person: people.clerk.user, read: true } })
    expect(await listed(people.clerk, saved.row_id)).toContain(slip)
    await expectStatus(await people.clerk.fetch(slip), 200)
    expect(await inFileTable(people.clerk, slip)).toBe(1)
  })

  test('a file whose open column was taken off the Table', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const photo = await uploaded(people.manager, 'photo.txt', { ref_table: STAFF })
    const line = await uploaded(people.manager, 'line.txt', { ref_table: LINE })
    const slip = await uploaded(people.manager, 'slip.txt', { ref_table: LINE })
    const saved = await save(people.manager, { photo, lines: [{ photo: line, slip }] })
    await takeOff(admin, STAFF, 'photo')
    await takeOff(admin, STAFF, 'lines')
    for (const url of [photo, line]) {
      expect(await listed(people.clerk, saved.row_id)).toContain(url)
      await expectStatus(await people.clerk.fetch(url), 200)
    }
    await closedToTheClerk(saved.row_id, slip, { ...people, manager: await createUser({ email: 'fc-system@example.test', roles: ['System Manager'] }) })
  })

  test('own records only: the restricted column is read on them, and on nobody else\'s', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    await grantRole(admin, { role: 'Fc Own', table: STAFF, can_read: true, can_write: true, can_create: true })
    await grantRole(admin, { role: 'Fc Own', table: 'File', can_read: true, can_create: true })
    await grantRole(admin, { role: 'Fc Own Slips', table: STAFF, can_read: true, can_write: true, can_create: true, own_rows_only: true })
    await grantRole(admin, { role: 'Fc Own Slips', table: STAFF, tier: 'restricted', can_read: true, can_write: true, can_create: true, own_rows_only: true })
    const asha = await createUser({ email: 'fc-asha@example.test', roles: ['Fc Own', 'Fc Own Slips'] })
    const hers = await uploaded(asha, 'hers.txt', { ref_table: STAFF })
    const theirs = await uploaded(people.manager, 'theirs.txt', { ref_table: STAFF })
    const own = await save(asha, { payslip: hers })
    const other = await save(people.manager, { payslip: theirs })
    expect(await listed(asha, own.row_id)).toEqual([hers])
    expect(await listed(asha, other.row_id)).toEqual([])
    expect(await inFileTable(asha, hers)).toBe(1)
    expect(await inFileTable(asha, theirs)).toBe(0)
  })
})

describe('the remembered column', () => {
  test('someone who may not read it cannot open the file by naming it in a column they may read', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    let saved = await save(people.manager, { payslip: url })
    saved = await change(people.manager, saved, { payslip: null })
    await change(people.clerk, saved, { photo: url })
    await expectStatus(await people.clerk.fetch(url), 403)
    expect(await listed(people.clerk, saved.row_id)).toEqual([])
  })

  test('someone who may read it can move the file to an open column, for everyone', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const saved = await save(people.manager, { payslip: url })
    await change(people.manager, saved, { payslip: null, photo: url })
    await expectStatus(await people.clerk.fetch(url), 200)
    expect(await listed(people.clerk, saved.row_id)).toEqual([url])
  })

  // The clerk names the payslip in their own column first; a manager's later save must not open it for them.
  test('a file named in an open column by someone who may not read its own stays closed when a manager saves the record', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    for (const before of [false, true]) {
      const url = await uploaded(people.manager, `june-${before}.txt`, { ref_table: STAFF })
      let saved = await save(people.manager, { payslip: url })
      // A file stored before files remembered their column.
      if (before) await sql`update file set ref_column = null where file_url = ${url}`
      else saved = await change(people.manager, saved, { payslip: null })
      saved = await change(people.clerk, saved, { photo: url })
      saved = await change(people.manager, saved, { title: 'Asha R' })
      await closedToTheClerk(saved.row_id, url, people)
      saved = await change(people.manager, saved, { payslip: null })
      await closedToTheClerk(saved.row_id, url, people)
      // Taken out of the open column and put there again by someone who may read the payslip: now it is meant.
      saved = await change(people.manager, saved, { photo: null })
      await change(people.manager, saved, { photo: url })
      await expectStatus(await people.clerk.fetch(url), 200)
    }
  })

  test('a file put in the restricted column too is restricted at once, and stays so when the open one lets it go', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    let saved = await save(people.manager, { photo: url })
    await expectStatus(await people.clerk.fetch(url), 200)
    saved = await change(people.manager, saved, { payslip: url })
    await closedToTheClerk(saved.row_id, url, people)
    await change(people.manager, saved, { photo: null })
    await closedToTheClerk(saved.row_id, url, people)
  })

  test('a file a restricted column holds is closed, whatever it remembers', async ({ admin, createUser }) => {
    const people = await world(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const saved = await save(people.manager, { payslip: url })
    await sql`update file set ref_column = 'photo' where file_url = ${url}`
    expect(await listed(people.clerk, saved.row_id)).toEqual([])
    await expectStatus(await people.clerk.fetch(url), 403)
  })

  test('undoing an acting-as session that moved a file to an open column closes it again', async ({ admin, createUser }) => {
    onTestFinished(removeActAsApps)
    const people = await world(admin, createUser)
    const { priya } = await actAsWorld(admin, createUser)
    const url = await uploaded(people.manager, 'june.txt', { ref_table: STAFF })
    const saved = await save(people.manager, { payslip: url })
    await expectStatus(await start(priya, people.manager.user), 200)
    const { viewing } = await priya.get<{ viewing: { session: string } }>('/api/view_as')
    await change(priya, saved, { payslip: null, photo: url })
    await exit(priya)
    await expectStatus(await people.clerk.fetch(url), 200)
    expect(await priya.post(`/api/view_as/sessions/${viewing.session}/undo`, {})).toMatchObject({ restored: 1 })
    await closedToTheClerk(saved.row_id, url, people)
  })

  test('undoing an acting-as session leaves a file as open or closed as it was, whoever undoes it', async ({ admin, createUser }) => {
    onTestFinished(removeActAsApps)
    const people = await world(admin, createUser)
    const { priya } = await actAsWorld(admin, createUser)
    /** Priya, who may not read the payslip herself, moves the photo to the payslip as the manager; then it is undone. */
    const movedAndUndone = async (saved: Saved, url: string, by: TestClient) => {
      await expectStatus(await start(priya, people.manager.user), 200)
      const { viewing } = await priya.get<{ viewing: { session: string } }>('/api/view_as')
      await change(priya, saved, { photo: null, payslip: url })
      await exit(priya)
      await closedToTheClerk(saved.row_id, url, people)
      expect(await by.post(`/api/view_as/sessions/${viewing.session}/undo`, {})).toMatchObject({ restored: 1 })
    }
    for (const [name, by] of [['priya', priya], ['admin', admin]] as const) {
      const photo = await uploaded(people.manager, `photo-${name}.txt`, { ref_table: STAFF })
      const saved = await save(people.manager, { photo })
      await movedAndUndone(saved, photo, by)
      await expectStatus(await people.clerk.fetch(photo), 200)
      expect(await listed(people.clerk, saved.row_id)).toEqual([photo])

      // One the clerk named in the open column without being allowed to read it was closed, and is again.
      const slip = await uploaded(people.manager, `slip-${name}.txt`, { ref_table: STAFF })
      let planted = await save(people.manager, { payslip: slip })
      planted = await change(people.manager, planted, { payslip: null })
      planted = await change(people.clerk, planted, { photo: slip })
      await movedAndUndone(planted, slip, by)
      await closedToTheClerk(planted.row_id, slip, people)
    }
  })

  test('an upload names a file column of its Table, or none', async ({ admin, createUser }) => {
    const { manager } = await world(admin, createUser)
    for (const fields of [{ ref_table: STAFF, ref_column: 'title' }, { ref_table: STAFF, ref_column: 'nothing' }, { ref_column: 'payslip' }])
      await expectStatus(await upload(manager, 'x.txt', fields as unknown as Record<string, string>), 417)
  })

  test('is forgotten when the file is moved to another record', async ({ admin, createUser }) => {
    const { manager, clerk } = await world(admin, createUser)
    await grantRole(admin, { role: 'Fc Manager', table: 'File', can_write: true })
    const url = await uploaded(manager, 'june.txt', { ref_table: STAFF })
    await save(manager, { payslip: url })
    const other = await save(manager, { title: 'Ravi' })
    const [file] = (await manager.get<{ data: { row_id: string; updated_at: string }[] }>(`/api/table/File?${new URLSearchParams({ fields: '["row_id","updated_at"]', filters: JSON.stringify([['file_url', '=', url]]) })}`)).data
    await manager.post('/api/save_row', { table: 'File', row: { ...file, ref_name: other.row_id } })
    expect(await listed(clerk, other.row_id)).toEqual([url])
  })
})
