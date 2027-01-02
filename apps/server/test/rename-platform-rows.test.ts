// #2014: a rename runs the Table's checks, and while they run the row is still stored under its old id. A check that
// asks "does another row have this?" must not take the row itself for another one.
import { describe, expect } from 'vitest'
import { sql } from '../src/db'
import { saveDoc } from '../src/document'
import { test } from './pg-test'
import type { TestClient } from 'feather-testing-postgres'

const rename = (admin: TestClient, table: string, row: string, to: string) =>
  admin.post<Record<string, unknown>>(`/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}:rename`, { new_name: to })

describe('renaming a row of a platform Table whose check looks at the other rows (#2014)', () => {
  test('the default Letter Head stays the default', async ({ admin }) => {
    const made = await saveDoc('Letter Head', { row_id: 'Rpr One', is_default: true, header_html: 'x' }, 'Administrator')
    const renamed = await rename(admin, 'Letter Head', String(made.row_id), 'Rpr Two')
    expect(renamed).toMatchObject({ row_id: 'Rpr Two', is_default: true })
    expect(await sql`select row_id, is_default from letter_head where row_id like 'Rpr %'`).toEqual([{ row_id: 'Rpr Two', is_default: true }])
  })

  test('a Tag is renamed, and keeps its word', async ({ admin }) => {
    await admin.post('/api/table_def', { name: 'Rpr Doc', columns: [{ column_name: 'title', column_type: 'Data' }] })
    const tag = await saveDoc('Tag', { ref_table: 'Rpr Doc', tag: 'urgent' }, 'Administrator')
    expect(await rename(admin, 'Tag', String(tag.row_id), 'rpr-tag')).toMatchObject({ row_id: 'rpr-tag', tag: 'urgent' })
  })

  test('a Metadata Override is renamed', async ({ admin }) => {
    await admin.post('/api/table_def', { name: 'Rpr Doc', columns: [{ column_name: 'title', column_type: 'Data' }] })
    const made = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Metadata Override', row: { table_name: 'Rpr Doc', column_name: 'title', property: 'label', value: 'X' } })
    expect(await rename(admin, 'Metadata Override', made.row_id, 'rpr-override')).toMatchObject({ row_id: 'rpr-override', value: 'X' })
  })

  test('an App Role Binding is renamed', async ({ admin }) => {
    await sql`insert into installed_app ${sql({ name: 'rprapp', manifest: { roles: ['Rpr App Role'] } as never })}`
    await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Rpr Role' } })
    const made = await saveDoc('App Role Binding', { app: 'rprapp', app_role: 'Rpr App Role', bound_role: 'Rpr Role' }, 'Administrator')
    expect(await rename(admin, 'App Role Binding', String(made.row_id), 'rpr-binding')).toMatchObject({ row_id: 'rpr-binding', bound_role: 'Rpr Role' })
  })
})
