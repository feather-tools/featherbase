// #1728: a file put in a record's file column is private, so it opens for whoever may open the record. A file chosen
// on a new record is tied to it when the record is saved, in the same change: only a file its own file columns point
// to, that this person uploaded for that Table and that is tied to no row yet. A column whose files are seen before
// sign-in or by people who can't open the record says so in its metadata (public_files), set only by the platform's
// migrations and an app's manifest.
import { describe, expect } from 'vitest'
import { sql } from '../src/db'
import { deleteStored } from '../src/storage'
import { migrationSchema } from '../src/runtime-migrations'
import { test } from './pg-test'
import type { CreateUserFn, TestClient } from 'feather-testing-postgres'
import { expectStatus, grantRole, makeTable } from './fixtures'

const NOTE = 'Inspection Note'
const OTHER = 'Inspection Plan'

async function upload(as: TestClient, name: string, table: string, isPrivate = true) {
  const form = new FormData()
  form.append('file', new File([`${name} bytes`], name, { type: 'image/png' }))
  form.append('is_private', isPrivate ? '1' : '0')
  form.append('ref_table', table)
  const response = await as.fetch('/api/upload_file', { method: 'POST', body: form })
  await expectStatus(response, 201)
  return String(((await response.json()) as { file_url: string }).file_url)
}

/** A writer who may add notes and upload files, and a reader who may only read notes. */
async function people(admin: TestClient, createUser: CreateUserFn) {
  await makeTable(admin, { name: NOTE, columns: ['title', 'photo:Attach Image', 'sketch:Attach'] })
  await makeTable(admin, { name: OTHER, columns: ['title', 'photo:Attach Image'] })
  await admin.post('/api/table_def', { name: `${NOTE} Strict`, columns: [{ column_name: 'title', column_type: 'Data', reqd: true }, { column_name: 'photo', column_type: 'Attach Image' }] })
  await grantRole(admin, { role: 'Note Writer', table: [NOTE, `${NOTE} Strict`, OTHER], can_read: true, can_write: true, can_create: true })
  await grantRole(admin, { role: 'Note Writer', table: 'File', can_read: true, can_create: true, own_rows_only: true })
  await grantRole(admin, { role: 'Note Reader', table: [NOTE, `${NOTE} Strict`], can_read: true })
  const writer = await createUser({ email: 'writer@example.test', roles: ['Note Writer'] })
  const otherWriter = await createUser({ email: 'other-writer@example.test', roles: ['Note Writer'] })
  const reader = await createUser({ email: 'reader@example.test', roles: ['Note Reader'] })
  return { writer, otherWriter, reader }
}

const tiedTo = async (url: string) => {
  const [row] = await sql`select ref_table, ref_name from file where file_url = ${url}`
  return row ? { table: row.ref_table, row: row.ref_name } : null
}

const opens = async (as: TestClient, url: string) => (await as.fetch(url)).status

describe('#1728: a file chosen on a new record is tied to it when it is saved', () => {
  test('once saved, it opens for someone who may read the record; before, it does not', async ({ admin, createUser }) => {
    const { writer, reader } = await people(admin, createUser)
    const url = await upload(writer, 'gate.png', NOTE)
    try {
      expect(await opens(reader, url)).toBe(403)
      const saved = await writer.post<{ row_id: string }>('/api/save_row', { table: NOTE, row: { title: 'North gate', photo: url } })
      expect(await tiedTo(url)).toEqual({ table: NOTE, row: saved.row_id })
      expect(await opens(reader, url)).toBe(200)
    } finally { await deleteStored(url).catch(() => {}) }
  })

  test('a refused save ties nothing, so nobody else can open the file', async ({ admin, createUser }) => {
    const { writer, reader } = await people(admin, createUser)
    const url = await upload(writer, 'gate.png', `${NOTE} Strict`)
    try {
      const refused = await writer.fetch('/api/save_row', { method: 'POST', body: JSON.stringify({ table: `${NOTE} Strict`, row: { photo: url } }) })
      await expectStatus(refused, 417)
      expect(await tiedTo(url)).toEqual({ table: `${NOTE} Strict`, row: null })
      expect(await opens(reader, url)).toBe(403)
    } finally { await deleteStored(url).catch(() => {}) }
  })

  test("only the files the record's columns point to: another upload of the same person stays untied", async ({ admin, createUser }) => {
    const { writer } = await people(admin, createUser)
    const chosen = await upload(writer, 'gate.png', NOTE)
    const abandoned = await upload(writer, 'old-form.png', NOTE)
    const sketch = await upload(writer, 'plan.txt', NOTE)
    try {
      const saved = await writer.post<{ row_id: string }>('/api/save_row', { table: NOTE, row: { title: 'North gate', photo: chosen, sketch } })
      expect(await tiedTo(chosen)).toEqual({ table: NOTE, row: saved.row_id })
      expect(await tiedTo(sketch)).toEqual({ table: NOTE, row: saved.row_id })
      expect(await tiedTo(abandoned)).toEqual({ table: NOTE, row: null })
    } finally { for (const url of [chosen, abandoned, sketch]) await deleteStored(url).catch(() => {}) }
  })

  test("someone else's upload, one for another Table, or one tied to a row already, is never tied", async ({ admin, createUser }) => {
    const { writer, otherWriter } = await people(admin, createUser)
    const theirs = await upload(otherWriter, 'theirs.png', NOTE)
    const elsewhere = await upload(writer, 'plan.png', OTHER)
    const first = await upload(writer, 'first.png', NOTE)
    try {
      const earlier = await writer.post<{ row_id: string }>('/api/save_row', { table: NOTE, row: { title: 'First', photo: first } })
      await writer.post('/api/save_row', { table: NOTE, row: { title: 'Theirs', photo: theirs } })
      await writer.post('/api/save_row', { table: NOTE, row: { title: 'Elsewhere', photo: elsewhere } })
      await writer.post('/api/save_row', { table: NOTE, row: { title: 'Second', photo: first } })
      expect(await tiedTo(theirs)).toEqual({ table: NOTE, row: null })
      expect(await tiedTo(elsewhere)).toEqual({ table: OTHER, row: null })
      expect(await tiedTo(first)).toEqual({ table: NOTE, row: earlier.row_id })
    } finally { for (const url of [theirs, elsewhere, first]) await deleteStored(url).catch(() => {}) }
  })
})

describe('#1728: a file chosen on a saved record is tied to it when the change is saved', () => {
  test("a page's upload for the Table only, then saved onto the record, opens for someone who may read the record", async ({ admin, createUser }) => {
    const { writer, reader } = await people(admin, createUser)
    const saved = await writer.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: NOTE, row: { title: 'North gate' } })
    const url = await upload(writer, 'gate.png', NOTE)
    try {
      await writer.post('/api/save_row', { table: NOTE, row: { row_id: saved.row_id, updated_at: saved.updated_at, photo: url } })
      expect(await tiedTo(url)).toEqual({ table: NOTE, row: saved.row_id })
      expect(await opens(reader, url)).toBe(200)
    } finally { await deleteStored(url).catch(() => {}) }
  })
})

describe('#1728: a public file stays as it is', () => {
  test('a public file uploaded before, or for a public column, is tied by no save, new or changed', async ({ admin, api, createUser }) => {
    const { writer } = await people(admin, createUser)
    const url = await upload(writer, 'gate.png', NOTE, false)
    try {
      const saved = await writer.post<{ row_id: string; updated_at: string }>('/api/save_row', { table: NOTE, row: { title: 'North gate', photo: url } })
      expect(await tiedTo(url)).toEqual({ table: NOTE, row: null })
      await writer.post('/api/save_row', { table: NOTE, row: { row_id: saved.row_id, updated_at: saved.updated_at, title: 'South gate' } })
      expect(await tiedTo(url)).toEqual({ table: NOTE, row: null })
      expect((await api.fetch(url)).status).toBe(200)
    } finally { await deleteStored(url).catch(() => {}) }
  })
})

describe('#1728: a column whose files are public says so in its metadata', () => {
  test("the site's logo, a person's picture and a glossary picture are public; another file column is not", async ({ admin }) => {
    const publicFiles = async (table: string) => Object.fromEntries(
      (await admin.get<{ columns: { column_name: string; column_type: string; public_files?: boolean }[] }>(`/api/table/${encodeURIComponent(table)}:meta`))
        .columns.filter((column) => column.column_type.startsWith('Attach')).map((column) => [column.column_name, Boolean(column.public_files)]))
    expect(await publicFiles('System Settings')).toMatchObject({ logo: true })
    expect(await publicFiles('Person')).toMatchObject({ user_image: true })
    expect(await publicFiles('Glossary Term')).toMatchObject({ picture: true })
    await makeTable(admin, { name: NOTE, columns: ['title', 'photo:Attach Image'] })
    expect(await publicFiles(NOTE)).toEqual({ photo: false })
  })

  test("a Table built in the Admin can't make a column's files public", async ({ admin }) => {
    const refused = await admin.fetch('/api/table_def', { method: 'POST', body: JSON.stringify({ name: NOTE, columns: [{ column_name: 'photo', column_type: 'Attach Image', public_files: true }] }) })
    await expectStatus(refused, 417)
    expect(await refused.json()).toMatchObject({ error: { fields: { public_files: expect.stringMatching(/app's manifest/) } } })
  })

  test("a Table changed in the Admin keeps a column's public_files, and can't change it", async ({ admin }) => {
    const glossary = await admin.get<{ columns: Record<string, unknown>[] }>('/api/table/Glossary%20Term:meta')
    const flipped = glossary.columns.map((column) => column.column_name === 'picture' ? { ...column, public_files: false } : column)
    const refused = await admin.fetch('/api/table_def/Glossary%20Term', { method: 'PUT', body: JSON.stringify({ name: 'Glossary Term', columns: flipped }) })
    await expectStatus(refused, 417)
    const kept = glossary.columns.map(({ public_files: _, ...column }) => column)
    await expectStatus(await admin.fetch('/api/table_def/Glossary%20Term', { method: 'PUT', body: JSON.stringify({ name: 'Glossary Term', columns: kept }) }), 200)
    const after = await admin.get<{ columns: { column_name: string; public_files?: boolean }[] }>('/api/table/Glossary%20Term:meta')
    expect(after.columns.find((column) => column.column_name === 'picture')?.public_files).toBe(true)
  })

  test("an app's manifest may say a file column's files are public, and only a file column's", () => {
    const step = (column: Record<string, unknown>) => ({ id: 'step_one', fromVersion: '0.1.0', toVersion: '0.2.0',
      operations: [{ kind: 'addColumn', table: 'shop.supplier', column }] })
    expect(migrationSchema.safeParse(step({ column_name: 'banner', column_type: 'Attach Image', public_files: true })).success).toBe(true)
    const wrong = migrationSchema.safeParse(step({ column_name: 'city', column_type: 'Data', public_files: true }))
    expect(wrong.success).toBe(false)
    expect(JSON.stringify(wrong.error?.issues)).toMatch(/Only a file column's files can be public/)
  })
})

describe("#1657: a record's list of files", () => {
  test("a settings Table's file is left out for someone who may not read the column it is in", async ({ admin, createUser }) => {
    await makeTable(admin, { name: 'Inspection Settings', kind: 'settings', columns: ['title', 'logo:Attach Image', { column_name: 'contract', column_type: 'Attach', tier: 'restricted' }] })
    const [logo, contract] = [await upload(admin, 'logo.png', 'Inspection Settings'), await upload(admin, 'contract.png', 'Inspection Settings')]
    await admin.post('/api/save_row', { table: 'Inspection Settings', row: { row_id: 'Inspection Settings', title: 'Inspections', logo, contract } })
    await sql`update file set ref_table = 'Inspection Settings', ref_name = 'Inspection Settings' where file_url in ${sql([logo, contract])}`
    await grantRole(admin, { role: 'Settings Reader', table: 'Inspection Settings', can_read: true })
    const reader = await createUser({ email: 'settings-reader@example.test', roles: ['Settings Reader'] })
    const listed = async (as: TestClient) => (await as.get<{ files: { file_name: string }[] }>('/api/files/Inspection%20Settings/Inspection%20Settings')).files.map((file) => file.file_name).sort()
    expect(await listed(reader)).toEqual(['logo.png'])
    expect(await listed(admin)).toEqual(['contract.png', 'logo.png'])
    for (const url of [logo, contract]) await deleteStored(url)
  })
})

describe('#1728: an app whose Table has a column of public files', () => {
  test('installs with the column marked, and only that one', async ({ admin }) => {
    const { cp, mkdtemp, readFile, rm, writeFile } = await import('node:fs/promises')
    const { resolve } = await import('node:path')
    const { discoverPackages } = await import('../src/runtime-packages')
    const directory = await mkdtemp(resolve('test/.public-files-'))
    try {
      await cp(resolve('../..', 'test-apps/other'), directory, { recursive: true })
      const manifest = JSON.parse(await readFile(resolve(directory, 'featherbase.json'), 'utf8'))
      manifest.tables[0].columns.push({ column_name: 'banner', column_type: 'Attach Image', public_files: true }, { column_name: 'receipt', column_type: 'Attach' })
      await writeFile(resolve(directory, 'featherbase.json'), JSON.stringify(manifest))
      expect(await discoverPackages([directory])).toEqual([])
      await admin.post('/api/install_app', { name: 'other' })
      const { columns } = await admin.get<{ columns: { column_name: string; public_files?: boolean }[] }>('/api/table/other.task:meta')
      expect(Object.fromEntries(columns.filter((c) => ['banner', 'receipt'].includes(c.column_name)).map((c) => [c.column_name, Boolean(c.public_files)]))).toEqual({ banner: true, receipt: false })
    } finally {
      await discoverPackages([])
      await rm(directory, { recursive: true, force: true })
    }
  })
})
