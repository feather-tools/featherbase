// #1765: a System Manager removes an app that is switched off, whether or not its code is still delivered.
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
})
