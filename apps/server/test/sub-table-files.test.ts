// #1735: a private file in a sub-table row belongs to the record the row is on, so it opens for whoever may open that
// record and nobody else; and until a file is on a record, the person who uploaded it may open it, and only they.
import { afterEach, describe, expect, onTestFinished } from 'vitest'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { sql } from '../src/db'
import { invalidateMeta } from '../src/meta'
import { deleteStored } from '../src/storage'
import { test } from './pg-test'
import { ACTOR, VIEWER, WORK, actAsWorld, exit, removeActAsApps, start } from './act-as-app'
import { expectStatus, grantRole, makeTable } from './fixtures'

const CHECK = 'Site Check'
const LINE = 'Site Check Line'
type Saved = { row_id: string; updated_at: string; lines: { row_id: string; photo: string | null }[] }

async function upload(as: TestClient, name: string, table: string | null, { row, isPrivate = true }: { row?: string; isPrivate?: boolean } = {}) {
  const form = new FormData()
  form.append('file', new File([`${name} bytes`], name, { type: 'image/png' }))
  form.append('is_private', isPrivate ? '1' : '0')
  if (table) form.append('ref_table', table)
  if (row) form.append('ref_name', row)
  return as.fetch('/api/upload_file', { method: 'POST', body: form })
}

async function uploaded(...sent: Parameters<typeof upload>) {
  const response = await upload(...sent)
  await expectStatus(response, 201)
  const { file_url } = (await response.json()) as { file_url: string }
  onTestFinished(() => deleteStored(file_url).catch(() => {}))
  return file_url
}

/** Writers add checks and files but may not read files; a reader may read checks only; a stranger has other work. */
async function people(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: LINE, kind: 'sub_table', columns: ['note', 'photo:Attach Image', { column_name: 'payslip', column_type: 'Attach', tier: 'restricted' }] })
  await makeTable(admin, { name: CHECK, columns: [{ column_name: 'title', column_type: 'Data', reqd: true }, 'photo:Attach Image', { column_name: 'lines', column_type: 'Sub-table', row_table: LINE }] })
  await makeTable(admin, { name: 'Other Work', columns: ['title'] })
  await grantRole(admin, { role: 'Check Writer', table: [CHECK, LINE], can_read: true, can_write: true, can_create: true, own_rows_only: true })
  await grantRole(admin, { role: 'Check Writer', table: 'File', can_create: true })
  await grantRole(admin, { role: 'Check Reader', table: CHECK, can_read: true })
  await grantRole(admin, { role: 'Stranger', table: ['Other Work', LINE], can_read: true })
  const person = (name: string, role: string) => createUser({ email: `${name}@example.test`, roles: [role] })
  return {
    writer: await person('writer', 'Check Writer'), otherWriter: await person('other-writer', 'Check Writer'),
    reader: await person('reader', 'Check Reader'), stranger: await person('stranger', 'Stranger'),
  }
}

const save = (as: TestClient, row: Record<string, unknown>) => as.post<Saved>('/api/save_row', { table: CHECK, row: { title: 'North gate', ...row } })
const opens = async (as: TestClient, url: string) => (await as.fetch(url)).status
const signed = (as: TestClient, url: string) => as.fetch(`/api/signed_url?file_url=${encodeURIComponent(url)}`)
const tiedTo = async (url: string) => {
  const [row] = await sql`select ref_table, ref_name from file where file_url = ${url}`
  return { table: row!.ref_table, row: row!.ref_name }
}
const listed = async (as: TestClient, id: string) =>
  (await as.get<{ files: { file_name: string }[] }>(`/api/files/${encodeURIComponent(CHECK)}/${id}`)).files.map((file) => file.file_name)

afterEach(removeActAsApps)

describe('#1735: a file in a sub-table row belongs to the record', () => {
  test('saved with a new record, it opens for whoever may open the record and for nobody else', async ({ admin, createUser }) => {
    const { writer, otherWriter, reader, stranger } = await people(admin, createUser)
    // A page may upload for the sub-table, or for the record's own Table.
    const forLine = await uploaded(writer, 'line.png', LINE)
    const forCheck = await uploaded(writer, 'check.png', CHECK)
    expect(await opens(reader, forLine)).toBe(403)
    const check = await save(writer, { lines: [{ note: 'a', photo: forLine }, { note: 'b', photo: forCheck }] })
    for (const url of [forLine, forCheck]) {
      expect(await tiedTo(url)).toEqual({ table: CHECK, row: check.row_id })
      expect(await opens(writer, url)).toBe(200)
      expect(await opens(reader, url)).toBe(200)
      // The stranger may read the sub-table, not the record; the other writer reads only their own checks.
      expect(await opens(stranger, url)).toBe(403)
      expect(await opens(otherWriter, url)).toBe(403)
    }
    expect(await listed(reader, check.row_id)).toEqual(['line.png', 'check.png'])
  })

  test('added to a saved record, it is tied with that change; a refused save ties nothing', async ({ admin, createUser }) => {
    const { writer, reader } = await people(admin, createUser)
    const check = await save(writer, { lines: [{ note: 'a' }] })
    const url = await uploaded(writer, 'line.png', LINE)
    const lines = [...check.lines, { note: 'b', photo: url }]
    await expectStatus(await writer.fetch('/api/save_row', { method: 'POST', body: JSON.stringify({ table: CHECK, row: { row_id: check.row_id, updated_at: check.updated_at, title: null, lines } }) }), 417)
    expect(await tiedTo(url)).toEqual({ table: LINE, row: null })
    expect(await opens(reader, url)).toBe(403)
    await save(writer, { row_id: check.row_id, updated_at: check.updated_at, lines })
    expect(await tiedTo(url)).toEqual({ table: CHECK, row: check.row_id })
    expect(await opens(reader, url)).toBe(200)
  })

  test("naming another person's file, or one for another Table, in one's own row ties nothing and opens nothing", async ({ admin, createUser }) => {
    const { writer, otherWriter } = await people(admin, createUser)
    const theirs = await uploaded(otherWriter, 'theirs.png', LINE)
    const taken = await uploaded(otherWriter, 'taken.png', LINE)
    const held = await save(otherWriter, { lines: [{ photo: taken }] })
    const elsewhere = await uploaded(admin, 'elsewhere.png', 'Other Work')
    await save(writer, { photo: theirs, lines: [{ photo: theirs }, { photo: taken }, { photo: elsewhere }] })
    await save(admin, { lines: [{ photo: elsewhere }] })
    expect(await tiedTo(theirs)).toEqual({ table: LINE, row: null })
    expect(await tiedTo(taken)).toEqual({ table: CHECK, row: held.row_id })
    expect(await tiedTo(elsewhere)).toEqual({ table: 'Other Work', row: null })
    for (const url of [theirs, taken, elsewhere]) expect(await opens(writer, url)).toBe(403)
  })

  test('moving or deleting the row changes nothing, and a copy of it on another record does not take the file along', async ({ admin, createUser }) => {
    const { writer, reader } = await people(admin, createUser)
    const url = await uploaded(writer, 'line.png', LINE)
    let check = await save(writer, { lines: [{ note: 'a', photo: url }, { note: 'b' }] })
    check = await save(writer, { row_id: check.row_id, updated_at: check.updated_at, lines: [...check.lines].reverse() })
    expect(await opens(reader, url)).toBe(200)
    await save(writer, { row_id: check.row_id, updated_at: check.updated_at, lines: [] })
    const other = await save(writer, { title: 'South gate', lines: [{ note: 'a', photo: url }] })
    expect(await tiedTo(url)).toEqual({ table: CHECK, row: check.row_id })
    expect(await opens(reader, url)).toBe(200)
    expect(await listed(reader, other.row_id)).toEqual([])
  })

  test('a share opens it, and taking the share back closes it, the address in hand included', async ({ admin, createUser }) => {
    const { writer, stranger } = await people(admin, createUser)
    const url = await uploaded(writer, 'line.png', LINE)
    const check = await save(writer, { lines: [{ photo: url }] })
    const share = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Share', row: { share_table: CHECK, share_name: check.row_id, person: stranger.user, read: true } })
    expect(await opens(stranger, url)).toBe(200)
    expect(await (await signed(stranger, url)).json()).toEqual({ signed_url: url })
    await admin.delete(`/api/table/Share/${share.row_id}`)
    expect(await opens(stranger, url)).toBe(403)
    await expectStatus(await signed(stranger, url), 403)
  })

  test('on a Table that keeps records to its members, it stays with them, whatever anyone else holds', async ({ admin, createUser }) => {
    const { writer, otherWriter, reader } = await people(admin, createUser)
    await sql`update table_def set access_policy = ${sql.json({ version: 1, roles: ['Check Writer'] })} where name = ${CHECK}`
    invalidateMeta()
    const url = await uploaded(writer, 'line.png', LINE)
    const check = await save(writer, { lines: [{ photo: url }] })
    expect(await tiedTo(url)).toEqual({ table: CHECK, row: check.row_id })
    expect(await opens(writer, url)).toBe(200)
    expect(await (await signed(writer, url)).json()).toEqual({ signed_url: url })
    for (const other of [otherWriter, reader, admin]) expect(await opens(other, url)).toBe(403)
  })

  test('a retired record keeps its files open to the same people', async ({ admin, createUser }) => {
    const { writer, reader, stranger } = await people(admin, createUser)
    const url = await uploaded(writer, 'line.png', LINE)
    const check = await save(writer, { lines: [{ photo: url }] })
    await admin.post(`/api/table/${encodeURIComponent(CHECK)}/${check.row_id}:retire`, { reason: 'Closed' })
    expect(await opens(reader, url)).toBe(200)
    expect(await opens(stranger, url)).toBe(403)
  })

  test("put on a saved row itself, it stays there and opens as the record does; a save moves one a column holds onto the record", async ({ admin, createUser }) => {
    const { writer, otherWriter, reader } = await people(admin, createUser)
    const check = await save(writer, { lines: [{ note: 'a' }] })
    const row = check.lines[0]!.row_id
    const loose = await uploaded(writer, 'loose.png', LINE, { row })
    const held = await uploaded(writer, 'held.png', LINE, { row })
    for (const url of [loose, held]) {
      expect(await tiedTo(url)).toEqual({ table: LINE, row })
      expect(await opens(reader, url)).toBe(200)
      expect(await opens(otherWriter, url)).toBe(403)
    }
    for (const refused of [otherWriter, reader]) await expectStatus(await upload(refused, 'no.png', LINE, { row }), 403)
    const saved = await save(writer, { row_id: check.row_id, updated_at: check.updated_at, lines: [{ ...check.lines[0], photo: held }] })
    // Pages that show a row's own photos find them on the row.
    expect(await tiedTo(loose)).toEqual({ table: LINE, row })
    expect(await tiedTo(held)).toEqual({ table: CHECK, row: check.row_id })
    await save(writer, { row_id: check.row_id, updated_at: saved.updated_at, lines: [] })
    expect(await opens(reader, held)).toBe(200)
  })

  test("the record's files leave out one in a sub-table column the reader may not read", async ({ admin, createUser }) => {
    const { reader } = await people(admin, createUser)
    const photo = await uploaded(admin, 'line.png', LINE)
    const payslip = await uploaded(admin, 'payslip.png', LINE)
    const check = await save(admin, { lines: [{ photo, payslip }] })
    expect((await reader.get<Saved>(`/api/table/${encodeURIComponent(CHECK)}/${check.row_id}`)).lines[0]).not.toHaveProperty('payslip')
    expect(await listed(reader, check.row_id)).toEqual(['line.png'])
    expect(await listed(admin, check.row_id)).toEqual(['line.png', 'payslip.png'])
  })

  test('nor any in a sub-table the reader may not read', async ({ admin, createUser }) => {
    const { reader } = await people(admin, createUser)
    await makeTable(admin, { name: 'Closed Check', columns: ['title', { column_name: 'lines', column_type: 'Sub-table', row_table: LINE, tier: 'restricted' }] })
    await grantRole(admin, { role: 'Check Reader', table: 'Closed Check', can_read: true })
    const photo = await uploaded(admin, 'line.png', LINE)
    const { row_id } = await admin.post<Saved>('/api/save_row', { table: 'Closed Check', row: { title: 'x', lines: [{ photo }] } })
    const files = await reader.get<{ files: unknown[] }>(`/api/files/Closed%20Check/${row_id}`)
    expect(files.files).toEqual([])
  })

  test('files from before: a public one stays public, a private one is tied when its uploader next saves the record', async ({ admin, api, createUser }) => {
    const { writer, reader, stranger } = await people(admin, createUser)
    const open = await uploaded(writer, 'open.png', LINE, { isPrivate: false })
    const loose = await uploaded(writer, 'loose.png', LINE)
    const onRow = await uploaded(writer, 'on-row.png', LINE)
    const check = await save(writer, { lines: [{ photo: open }, { photo: loose }, { photo: onRow }] })
    // As they were left before this change: one for the sub-table only, one on the sub-table row itself.
    await sql`update file set ref_table = ${LINE}, ref_name = null, ref_column = null where file_url = ${loose}`
    await sql`update file set ref_table = ${LINE}, ref_name = ${check.lines[2]!.row_id}, ref_column = null where file_url = ${onRow}`
    expect(await tiedTo(open)).toEqual({ table: LINE, row: null })
    expect(await opens(api, open)).toBe(200)
    expect(await opens(reader, loose)).toBe(403)
    expect(await opens(reader, onRow)).toBe(200)
    expect(await opens(stranger, onRow)).toBe(403)
    await save(writer, { row_id: check.row_id, updated_at: check.updated_at, title: 'South gate' })
    expect(await opens(reader, loose)).toBe(200)
  })
})

describe('#1735: the uploader opens a file that is on no record yet', () => {
  test('without the right to read files, and nobody else does', async ({ admin, api, createUser }) => {
    const { writer, otherWriter, reader } = await people(admin, createUser)
    const url = await uploaded(writer, 'gate.png', CHECK)
    expect(await opens(writer, url)).toBe(200)
    // The plain address, checked each time: a signed link would outlive the save.
    expect(await (await signed(writer, url)).json()).toEqual({ signed_url: url })
    for (const other of [otherWriter, reader]) {
      expect(await opens(other, url)).toBe(403)
      await expectStatus(await signed(other, url), 403)
    }
    expect(await opens(api, url)).toBe(401)
  })

  test('only until it is on a record: then it opens as the record does', async ({ admin, createUser }) => {
    const { writer } = await people(admin, createUser)
    const url = await uploaded(writer, 'gate.png', CHECK)
    const theirs = await save(admin, { title: 'Not the writer’s' })
    await sql`update file set ref_name = ${theirs.row_id} where file_url = ${url}`
    expect(await opens(writer, url)).toBe(403)
    await expectStatus(await signed(writer, url), 403)
  })

  test('only while they may read the Table it was uploaded for, and only a file uploaded for a Table', async ({ admin, createUser }) => {
    const { writer } = await people(admin, createUser)
    const url = await uploaded(writer, 'gate.png', CHECK)
    const loose = await uploaded(writer, 'loose.png', null)
    expect(await opens(writer, loose)).toBe(403)
    await sql`delete from permission where role = 'Check Writer' and ref_table = ${CHECK}`
    expect(await opens(writer, url)).toBe(403)
  })

  test('someone viewing as them, or acting as them, sees it as they do, and not once they stop', async ({ admin, createUser }) => {
    const { priya, ravi, meena } = await actAsWorld(admin, createUser)
    await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'File', role: 'All', operation: 'create', scope_mode: 'all', column_rule: 'basic' } })
    const url = await uploaded(meena, 'gate.png', WORK)
    expect(await opens(meena, url)).toBe(200)
    for (const [tester, role] of [[ravi, VIEWER], [priya, ACTOR]] as const) {
      expect(await opens(tester, url), role).toBe(403)
      await expectStatus(await start(tester, meena.user), 200)
      expect(await opens(tester, url), role).toBe(200)
      await expectStatus(await exit(tester), 200)
      expect(await opens(tester, url), role).toBe(403)
    }
  })
})

test("a record whose sub-table has no file columns still lists its own files", async ({ admin }) => {
  await makeTable(admin, { name: 'Plain Line', kind: 'sub_table', columns: ['note'] })
  await makeTable(admin, { name: 'Plain Check', columns: ['title', 'photo:Attach Image', { column_name: 'lines', column_type: 'Sub-table', row_table: 'Plain Line' }] })
  const photo = await uploaded(admin, 'gate.png', 'Plain Check')
  const check = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Plain Check', row: { title: 'North gate', photo, lines: [{ note: 'a' }] } })
  expect((await admin.get<{ files: { file_name: string }[] }>(`/api/files/Plain%20Check/${check.row_id}`)).files.map((file) => file.file_name)).toEqual(['gate.png'])
})
