// #1765: a System Manager removes an app that is switched off, whether or not its code is still delivered.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { describe, expect } from 'vitest'
import { test } from './pg-test'
import { sql } from '../src/db'
import { createTable } from '../src/table-engine'
import { renameTable } from '../src/table-rename'
import { appFolder, install, table, text } from './app-removal-world'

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
