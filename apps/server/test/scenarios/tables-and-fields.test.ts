// tables-and-fields' fenced scenario that the server alone proves (#1070): the
// readable-labels migration applied over a database whose wording people have
// already changed. The test is one fenced scenario of
// openspec/specs/tables-and-fields/spec.md, step by step; the scenarios a
// person reads on screen are in apps/web/test/scenarios/.
import { describe, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { sql } from '../../src/db'
import { invalidateMeta } from '../../src/meta'
import { provisionApp } from '../../src/app-lifecycle'
import { applyMigrations, migrationSchema } from '../../src/runtime-migrations'
import { createTable } from '../../src/table-engine'
import { expectRefused, tableRef } from '../fixtures'
import { test } from '../pg-test'
import { scenarioFor } from '../scenario'

const scenario = scenarioFor(test, 'tables-and-fields')
const migration = readFileSync(new URL('../../migrations/0006_readable_labels.sql', import.meta.url), 'utf8')

describe('tables-and-fields', () => {
  scenario('Upgrade preserves customized wording', async ({ admin, seed }, step) => {
    let overridesBefore: unknown[] = []
    await step('the user has customized and translated labels beside unchanged platform defaults', async () => {
      await sql`update column_def set label = case column_name
        when 'client_id' then 'client_id' when 'service_url' then 'My endpoint wording'
        when 'new_person' then 'new_person' end
        where parent = 'Sign In Method' and column_name in ('client_id', 'service_url', 'new_person')`
      await seed('Translation', { row_id: 'labels-826-new-person', language: 'fr', source_text: 'new_person', translated_text: 'Politique conservée' })
      await admin.post('/api/table/Metadata%20Override', {
        row_id: 'labels-826-override', table_name: 'Sign In Method', column_name: 'client_id', property: 'label', value: 'Customer key override',
      })
      overridesBefore = [...(await sql`select * from metadata_override order by row_id`)]
    })
    await step('the platform label update is applied', async () => {
      await sql.unsafe(migration)
      invalidateMeta()
    })
    await step('eligible unchanged platform defaults become readable without displacing installed translations', async () => {
      const rows = await sql`select column_name, label from column_def
        where parent = 'Sign In Method' and column_name in ('client_id', 'new_person') order by column_name`
      expect([...rows]).toEqual([{ column_name: 'client_id', label: 'Client ID' }, { column_name: 'new_person', label: 'new_person' }])
    })
    await step("the user's custom wording and effective translations remain unchanged", async () => {
      expect([...(await sql`select label from column_def where parent = 'Sign In Method' and column_name = 'service_url'`)])
        .toEqual([{ label: 'My endpoint wording' }])
      expect([...(await sql`select * from metadata_override order by row_id`)]).toEqual(overridesBefore)
      expect([...(await sql`select translated_text from translation where source_text = 'new_person' and language = 'fr'`)])
        .toEqual([{ translated_text: 'Politique conservée' }])
    })
  })
  scenario('A due date cannot be ticked', async ({ admin }, step) => {
    const done = { column_name: 'done', label: 'Done', column_type: 'Check' }
    const due = { column_name: 'due', label: 'Due', column_type: 'Date' }
    let refused: Promise<unknown>
    const save = (columns: object[]) => admin.put('/api/table_def/Task', { name: 'Task', columns })
    await step('a table "Task" with a yes/no column "Done" and a date column "Due"', () =>
      admin.post('/api/table_def', { name: 'Task', columns: [done, due] }))
    await step('the user marks "Due" to be ticked in the list', () => {
      refused = expectRefused(save([done, { ...due, tick_in_list: true }]), 417)
    })
    await step('it is refused, naming "Due"', async () => {
      expect(await refused).toMatchObject({ fields: { due: 'Due is a Date column; only a yes/no (Check) column can be ticked in the list' } })
    })
    await step('the user marks "Done" to be ticked in the list', () => save([{ ...done, tick_in_list: true }, due]))
    await step('it is saved', async () => {
      const meta = await admin.get<{ columns: { column_name: string; tick_in_list: boolean }[] }>(tableRef('Task').metaUrl)
      expect(meta.columns.map((c) => [c.column_name, c.tick_in_list])).toEqual([['done', true], ['due', false]])
    })
  })

  scenario('An installed app starts ticking its tasks', ({ admin: _admin }, step) => provisionApp('chores', async () => {
    const rows = async () => [...(await sql`select * from chores.task`)]
    let before: unknown[] = []
    await step('an installed app whose "Done" column is not marked, holding the task "Buy milk"', async () => {
      await createTable({ name: 'chores.task', label: 'Task', columns: [
        { column_name: 'title', label: 'Title', column_type: 'Data' }, { column_name: 'done', label: 'Done', column_type: 'Check' },
      ] }, 'chores')
      await sql`insert into chores.task (row_id, title) values ('t1', 'Buy milk')`
      before = await rows()
    })
    await step('a new version of the app marks "Done" to be ticked in the list', () =>
      applyMigrations([migrationSchema.parse({ id: 'tick_done', fromVersion: '1.0.0', toVersion: '1.1.0', operations: [
        { kind: 'alterColumn', table: 'chores.task', column: 'done', from: { tick_in_list: null }, to: { tick_in_list: true } },
      ] })], 'chores'))
    await step('the column is marked', async () => {
      expect([...(await sql`select column_name, tick_in_list from column_def where parent = 'chores.task' order by position`)])
        .toEqual([{ column_name: 'title', tick_in_list: false }, { column_name: 'done', tick_in_list: true }])
    })
    await step('"Buy milk" is exactly as it was', async () => expect(await rows()).toEqual(before))
  }))
})
