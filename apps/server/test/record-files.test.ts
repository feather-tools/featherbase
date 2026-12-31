// #1657: a record's list of files (/api/files/:table/:row) opens the record as the caller and then lists what hangs
// on it. The scenarios (files-and-sharing) prove who sees them; here, what a role, a share, a scope and an app's own
// address change, and that what is offered is what the server accepts.
import { afterEach, describe, expect, onTestFinished } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { test } from './pg-test'
import { createUserWithRole, expectStatus, grantRole } from './fixtures'
import { config } from '../src/config'
import { parseInstanceAddresses } from '../src/instance-addresses'
import { sql } from '../src/db'
import { deleteStored, saveUpload } from '../src/storage'
import { WORK, actAsWorld, send } from './act-as-app'

const TABLE = 'Rf Order'
const at = (row: string) => `/api/files/${encodeURIComponent(TABLE)}/${row}`
interface Listed { row_id: string; file_name: string; file_url: string; may_remove: boolean }
const filesOf = async (who: TestClient, row: string) => (await who.get<{ files: Listed[] }>(at(row))).files

async function attach(who: TestClient, row: string, name: string, type = 'text/plain') {
  const form = new FormData()
  form.append('ref_table', TABLE)
  form.append('ref_name', row)
  form.append('is_private', '1')
  form.append('file', new File(['the content'], name, { type }))
  const res = await who.fetch('/api/upload_file', { method: 'POST', body: form })
  if (res.status === 201) {
    const { file_url } = (await res.clone().json()) as { file_url: string }
    onTestFinished(() => deleteStored(file_url).catch(() => {}))
  }
  return res
}

const orders = (admin: TestClient) =>
  admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [{ column_name: 'customer', column_type: 'Data' }] })
const order = (who: TestClient, row_id: string) => who.post('/api/save_row', { table: TABLE, row: { row_id, customer: 'Kumar Stores' } })

afterEach(() => { config.instanceAddresses = null })

describe("a record's files", () => {
  test("are listed for the person's own rows and not for anyone else's", async ({ admin, createUser }) => {
    await orders(admin)
    const agent = await createUserWithRole(admin, createUser, { role: 'Rf Agent', table: TABLE, can_read: true, can_write: true, can_create: true, own_rows_only: true })
    await order(admin, 'O-THEIRS')
    await order(agent, 'O-MINE')
    await expectStatus(await attach(admin, 'O-THEIRS', 'payslip.txt'), 201)
    await expectStatus(await attach(agent, 'O-MINE', 'receipt.txt'), 201)
    expect((await filesOf(agent, 'O-MINE')).map((f) => f.file_name)).toEqual(['receipt.txt'])
    await expectStatus(await agent.fetch(at('O-THEIRS')), 403)
    // Shared with them, the record opens, and so do its files.
    await admin.post('/api/save_row', { table: 'Share', row: { share_table: TABLE, share_name: 'O-THEIRS', person: agent.user, read: true } })
    const [payslip] = await filesOf(agent, 'O-THEIRS')
    expect(payslip!.file_name).toBe('payslip.txt')
    await expectStatus(await agent.fetch(payslip!.file_url), 200)
  })

  test('of a record that does not exist are not found', async ({ admin }) => {
    await orders(admin)
    await expectStatus(await admin.fetch(at('O-NONE')), 404)
  })

  test('are not listed for a caller who is not signed in', async ({ admin, api }) => {
    await orders(admin)
    await order(admin, 'O-1')
    await expectStatus(await api.fetch(at('O-1')), 401)
  })

  test('are offered for adding exactly to those the upload accepts, and for removing to those the removal accepts', async ({ admin, createUser }) => {
    await orders(admin)
    await order(admin, 'O-1')
    const may = async (who: TestClient) => (await who.get<{ upload: boolean }>(`/api/table/${encodeURIComponent(TABLE)}/O-1:capabilities`)).upload
    const reader = await createUserWithRole(admin, createUser, { role: 'Rf Reader', table: TABLE, can_read: true })
    expect(await may(reader)).toBe(false)
    await expectStatus(await attach(reader, 'O-1', 'no.txt'), 403)
    // Changing the record is enough to add, and does not give removal.
    const editor = await createUserWithRole(admin, createUser, { role: 'Rf Editor', table: TABLE, can_read: true, can_write: true })
    expect(await may(editor)).toBe(true)
    await expectStatus(await attach(editor, 'O-1', 'yes.txt'), 201)
    const [file] = await filesOf(editor, 'O-1')
    expect(file!.may_remove).toBe(false)
    await expectStatus(await editor.fetch(`/api/table/File/${file!.row_id}`, { method: 'DELETE' }), 403)
    // The right to delete files gives removal, on a record they can open.
    await grantRole(admin, { role: 'Rf Reader', table: 'File', can_read: true, can_delete: true })
    const [same] = await filesOf(reader, 'O-1')
    expect(same!.may_remove).toBe(true)
    await expectStatus(await reader.fetch(`/api/table/File/${same!.row_id}`, { method: 'DELETE' }), 200)
    expect(await filesOf(reader, 'O-1')).toEqual([])
  })

  test("open on the address of an app, where only that app's pages are served", async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    await attach(admin, 'O-1', 'receipt.txt')
    config.instanceAddresses = parseInstanceAddresses(JSON.stringify([
      { address: 'https://orders.example.com', opens: 'orders', emails: true }, { address: 'https://featherbase.example.com', opens: 'admin' },
    ]), 'test')
    const { files: [file] } = (await (await admin.fetch(`https://orders.example.com${at('O-1')}`)).json()) as { files: Listed[] }
    const opened = await admin.fetch(`https://orders.example.com${file!.file_url}`, { redirect: 'manual' })
    await expectStatus(opened, 200)
    expect(await opened.text()).toBe('the content')
  })

  test('open and keep their name when it is long or not plain English letters', async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    // What macOS names a screenshot: a narrow space before AM. And a Tamil name.
    for (const name of ['Screenshot at 10.30.00\u202fAM.txt', 'ரசீது.txt', `${'a long name '.repeat(11)}.txt`]) {
      await expectStatus(await attach(admin, 'O-1', name), 201)
      const file = (await filesOf(admin, 'O-1')).find((f) => f.file_name === name)
      const opened = await admin.fetch(file!.file_url)
      await expectStatus(opened, 200)
      expect(opened.headers.get('content-disposition')).toContain(/^[ -~]*$/.test(name) ? `filename="${name}"` : `filename*=UTF-8''${encodeURIComponent(name)}`)
    }
  })

  test("keep the marks of a name that a header's own writing uses", async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    const name = "Ravi's bill (copy*) ரசீது.txt"
    await expectStatus(await attach(admin, 'O-1', name), 201)
    const said = (await admin.fetch((await filesOf(admin, 'O-1'))[0]!.file_url)).headers.get('content-disposition')!
    const encoded = said.split("filename*=UTF-8''")[1]!
    expect(encoded).not.toMatch(/['()*]/)
    expect(decodeURIComponent(encoded)).toBe(name)
  })

  test('leave out the one kept in a column the reader may not read', async ({ admin, createUser }) => {
    await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [
      { column_name: 'customer', column_type: 'Data' }, { column_name: 'payslip', column_type: 'Attach', tier: 'restricted' },
    ] })
    await order(admin, 'O-1')
    await attach(admin, 'O-1', 'receipt.txt')
    const { file_url } = (await (await attach(admin, 'O-1', 'payslip.txt')).json()) as { file_url: string }
    const url = `/api/table/${encodeURIComponent(TABLE)}/O-1`
    await admin.fetch(url, { method: 'PATCH', body: JSON.stringify({ payslip: file_url, updated_at: (await admin.get<{ updated_at: string }>(url)).updated_at }) })
    const reader = await createUserWithRole(admin, createUser, { role: 'Rf Reader', table: TABLE, tier: 'basic', can_read: true })
    expect(await reader.get(url)).not.toHaveProperty('payslip')
    expect((await filesOf(reader, 'O-1')).map((f) => f.file_name)).toEqual(['receipt.txt'])
    expect((await filesOf(admin, 'O-1')).map((f) => f.file_name)).toEqual(['receipt.txt', 'payslip.txt'])
  })

  test('are the same through a view of its Table', async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    await attach(admin, 'O-1', 'receipt.txt')
    await admin.post('/api/table_def', { name: 'Rf Kumar Orders', kind: 'view', view_of: TABLE, view_filters: [['customer', '=', 'Kumar Stores']] })
    const { files } = await admin.get<{ files: Listed[] }>('/api/files/Rf%20Kumar%20Orders/O-1')
    expect(files.map((f) => f.file_name)).toEqual(['receipt.txt'])
  })

  test('that are a web page or an SVG are saved, never opened as part of the app', async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    for (const [name, type, served] of [['page.html', 'text/html', 'application/octet-stream'], ['drawing.svg', 'image/svg+xml', 'image/svg+xml']] as const) {
      await expectStatus(await attach(admin, 'O-1', name, type), 201)
      const file = (await filesOf(admin, 'O-1')).find((f) => f.file_name === name)
      const opened = await admin.fetch(file!.file_url)
      expect(opened.headers.get('content-disposition')).toBe(`attachment; filename="${name}"`)
      expect(opened.headers.get('content-type')).toBe(served)
      expect(file).toMatchObject({ shown_in_place: false })
    }
  })

  // A link in a page names no app version, and a file is content, not a shape the page must know.
  test("open by a plain link on a record of an app that has had a migration", async ({ admin, createUser }) => {
    const { meena } = await actAsWorld(admin, createUser)
    await send(meena, 'POST', '/api/save_row', { table: WORK, row: { row_id: 'm-1', title: 'Count the shelf' } })
    const { file_url } = await saveUpload(Buffer.from('the content'), 'a.txt', true)
    onTestFinished(() => deleteStored(file_url).catch(() => {}))
    await sql`insert into file ${sql({ row_id: 'rf-m1', file_name: 'a.txt', mime_type: 'text/plain', file_url, ref_table: WORK, ref_name: 'm-1', is_private: true })}`
    await expectStatus(await admin.fetch(`/api/table/${WORK}/m-1`), 409)
    await expectStatus(await admin.fetch(file_url), 200)
  })
})

// #1896: a comment names files on its record; the record's history lists the files with who put them there.
describe('files a comment is about', () => {
  const activityOf = async (who: TestClient, row: string) => who.get<{ comments: { content: string; files?: string[] }[]; files: { row_id: string; file_name: string; author_name: string }[] }>(`/api/activity/${encodeURIComponent(TABLE)}/${row}`)
  const comment = (who: TestClient, row: string, files: unknown, more = {}) => who.fetch('/api/save_row', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ table: 'Comment', row: { ref_table: TABLE, ref_name: row, content: 'The quote', files, ...more } }) })

  test('are kept with it and listed in the history', async ({ admin }) => {
    await orders(admin)
    await order(admin, 'O-1')
    await attach(admin, 'O-1', 'quote.txt')
    const [quote] = await filesOf(admin, 'O-1')
    await expectStatus(await comment(admin, 'O-1', [quote!.row_id]), 201)
    const { comments, files } = await activityOf(admin, 'O-1')
    expect(comments).toMatchObject([{ content: 'The quote', files: [quote!.row_id] }])
    expect(files).toMatchObject([{ row_id: quote!.row_id, file_name: 'quote.txt', author_name: expect.any(String) }])
  })

  test('must be on the same record, and only its writer changes them (#1936)', async ({ admin, createUser }) => {
    await orders(admin)
    await order(admin, 'O-1')
    await order(admin, 'O-2')
    await attach(admin, 'O-2', 'other.txt')
    const [other] = await filesOf(admin, 'O-2')
    for (const files of [[other!.row_id], ['none'], 'other.txt', [7]]) await expectStatus(await comment(admin, 'O-1', files), 417)
    const saved = await (await comment(admin, 'O-2', [])).json() as { row_id: string; updated_at: string }
    const change = async (who: typeof admin, files: unknown) => {
      const { updated_at } = await admin.get<{ updated_at: string }>(`/api/table/Comment/${saved.row_id}`)
      return comment(who, 'O-2', files, { row_id: saved.row_id, updated_at })
    }
    await expectStatus(await change(await createUser({ email: 'manager-1936@example.test', roles: ['System Manager'] }), [other!.row_id]), 403)
    await expectStatus(await change(admin, ['none']), 417)
    await attach(admin, 'O-1', 'elsewhere.txt')
    await expectStatus(await change(admin, [(await filesOf(admin, 'O-1'))[0]!.row_id]), 417)
    await expectStatus(await change(admin, [other!.row_id]), 201)
    expect((await activityOf(admin, 'O-2')).comments[0]).toMatchObject({ files: [other!.row_id] })
  })
  test('are never those in a column: they have readers of their own, and the history has them as that column\'s change', async ({ admin }) => {
    await admin.post('/api/table_def', { name: TABLE, id_pattern: 'prompt', columns: [{ column_name: 'customer', column_type: 'Data' }, { column_name: 'slip', column_type: 'Attach' }] })
    await order(admin, 'O-1')
    const { file_url } = await (await attach(admin, 'O-1', 'slip.txt')).json() as { file_url: string }
    const row = await admin.get<{ updated_at: string }>(`/api/table/${encodeURIComponent(TABLE)}/O-1`)
    await admin.post('/api/save_row', { table: TABLE, row: { row_id: 'O-1', slip: file_url, updated_at: row.updated_at } })
    const [slip] = await filesOf(admin, 'O-1')
    expect(slip).toMatchObject({ file_name: 'slip.txt', in_column: true })
    await expectStatus(await comment(admin, 'O-1', [slip!.row_id]), 417)
    const { files } = await activityOf(admin, 'O-1')
    expect(files).toEqual([])
  })
})
