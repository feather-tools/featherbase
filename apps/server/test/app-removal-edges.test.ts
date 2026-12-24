// #1765: removing an app where something around it was changed by hand, or is not what the app left.
import type { TestClient } from 'feather-testing-postgres'
import { describe, expect } from 'vitest'
import { sql } from '../src/db'
import { createTable } from '../src/table-engine'
import { appFolder, install, preview, remove, save, switchOff, table, text } from './app-removal-world'
import { expectRefused } from './fixtures'
import { test } from './pg-test'

const SHELF = 'storeroom.shelf'
async function storeroom(admin: TestClient, extra: Record<string, unknown> = {}, columns: unknown[] = [text('title')]) {
  await install(admin, [await appFolder('storeroom', [table(SHELF, columns)], extra)], 'storeroom')
  await save(admin, SHELF, { title: 'Bolts' })
  await switchOff(admin, 'storeroom')
}

describe('a removal', () => {
  test('is refused for a request that is not JSON', async ({ admin }) => {
    for (const path of ['/api/preview_app_removal', '/api/remove_app'])
      expect((await admin.fetch(path, { method: 'POST', body: 'storeroom' })).status).toBe(417)
  })

  test('counts nothing for a shared line-item Table that holds none of its lines', async ({ admin }) => {
    await createTable({ name: 'Measure', kind: 'sub_table', module: 'Places', columns: [text('size')] })
    await sql`insert into featherbase.measure (row_id, parent, parenttype, parentfield, size) values ('kept', '1', 'Elsewhere', 'sizes', 'M5')`
    await storeroom(admin, {}, [text('title'), { column_name: 'sizes', column_type: 'Sub-table', row_table: 'Measure' }])
    expect((await preview(admin, 'storeroom')).goes.map((g) => g.what)).not.toContain('Measure')
    await remove(admin, 'storeroom')
    expect(await sql`select row_id from featherbase.measure`).toEqual([{ row_id: 'kept' }])
  })

  test('passes over a role someone already deleted, and keeps one that is now the platform\'s own', async ({ admin }) => {
    await storeroom(admin, { roles: ['Shelf Keeper', 'Shelf Reader'] })
    await sql`delete from role where row_id = 'Shelf Keeper'`
    // A later platform version may take up a name the app once made.
    await sql`update installed_app set roles = roles || '["System Manager"]' where name = 'storeroom'`
    const seen = await preview(admin, 'storeroom')
    expect(seen.roles).toEqual([{ role: 'Shelf Reader', people: 0 }])
    expect(seen.stays).toEqual([{ what: 'The role System Manager', why: "It is one of Featherbase's own" }])
  })

  test('takes only its own shortcuts off the home pages, and leaves one whose shortcuts are not a list', async ({ admin }) => {
    await storeroom(admin)
    const other = [{ label: 'People', link_to: 'Person' }]
    const pages = { mixed: [...other, { label: 'Shelves', link_to: SHELF }], theirs: other, odd: { note: 'by hand' } }
    for (const [row_id, shortcuts] of Object.entries(pages))
      await sql`insert into home_page ${sql({ row_id, label: row_id, module: 'Places', shortcuts: sql.json(shortcuts as never) } as never)}`
    await remove(admin, 'storeroom')
    const left = await sql`select row_id, shortcuts from home_page where row_id = any(${Object.keys(pages)}) order by row_id`
    expect(left).toEqual([{ row_id: 'mixed', shortcuts: other }, { row_id: 'odd', shortcuts: pages.odd }, { row_id: 'theirs', shortcuts: other }])
  })

  test('fails whole when a record that points at it cannot be cleared for a reason that is no refusal', async ({ admin }) => {
    await createTable({ name: 'Memo', module: 'Places', columns: [
      { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' }, { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }] })
    await install(admin, [await appFolder('storeroom', [table(SHELF)])], 'storeroom')
    await save(admin, SHELF, { title: 'Bolts' })
    await save(admin, 'Memo', { about_table: SHELF, about: '1' })
    await switchOff(admin, 'storeroom')
    await sql.unsafe(`create function featherbase.memo_breaks() returns trigger language plpgsql as $$ begin raise exception 'made to fail'; end $$;
      create trigger memo_breaks before update on featherbase.memo for each row execute function featherbase.memo_breaks()`)
    await expectRefused(admin.post('/api/preview_app_removal', { name: 'storeroom' }), 500)
    expect(await sql`select about_table, about from featherbase.memo`).toEqual([{ about_table: SHELF, about: '1' }])
    expect(await sql`select name from installed_app where name = 'storeroom'`).toHaveLength(1)
  })
})
