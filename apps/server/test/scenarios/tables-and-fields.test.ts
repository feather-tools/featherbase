// tables-and-fields' fenced scenario that the server alone proves (#1070): the
// readable-labels migration applied over a database whose wording people have
// already changed. The test is one fenced scenario of
// openspec/specs/tables-and-fields/spec.md, step by step; the scenarios a
// person reads on screen are in apps/web/test/scenarios/.
import { describe, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { sql } from '../../src/db'
import { invalidateMeta } from '../../src/meta'
import { expectRefused, grantRole, makeTable } from '../fixtures'
import type { ColumnUses } from '../../src/column-uses'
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

  // ---- What uses a column (#2010) ----

  const CHENNAI = [['city', '=', 'Chennai']]
  const cityUses = '/api/table_def/Customer/columns/city/uses'
  const emailRule = { row_id: 'Chennai news', ref_table: 'Customer', event: 'on_save', condition_field: 'city', condition_value: 'Chennai', recipient: 'a@example.test', enabled: true }

  scenario('The saved view keeps the old name', async ({ admin }, step) => {
    let uses: ColumnUses['uses'] = []
    await step('"Customer" rows are named by their "city" column', () => makeTable(admin, { name: 'Customer', module: 'Custom', columns: ['customer_name', 'city'], title_column: 'city' }))
    await step('the shared view "Chennai customers" filters by city', () => admin.post('/api/saved_views', { table: 'Customer', label: 'Chennai customers', filters: CHENNAI, shared: true }))
    await step('the user asks what uses the city column', async () => {
      uses = (await admin.get<ColumnUses>(cityUses)).uses
    })
    await step("the table's own naming is listed as following a rename", () =>
      expect(uses).toContainEqual(expect.objectContaining({ kind: 'This Table', how: 'names each row', after_rename: 'follows' })))
    await step('"Chennai customers" is listed as keeping the old name', () =>
      expect(uses).toContainEqual(expect.objectContaining({ name: 'Chennai customers', after_rename: 'keeps' })))
  })

  scenario('A rule the user may not open', async ({ admin, createUser }, step) => {
    let clerk!: Awaited<ReturnType<typeof createUser>>
    let answer!: ColumnUses
    await step('a clerk may read "Customer" but not email rules', async () => {
      await makeTable(admin, { name: 'Customer', module: 'Custom', columns: ['customer_name', 'city'] })
      await grantRole(admin, { role: 'Customer Clerk', table: 'Customer', can_read: true })
      clerk = await createUser({ roles: ['Customer Clerk'] })
      await expectRefused(clerk.get('/api/table/Email%20Rule'), 403)
    })
    await step('the shared view "Chennai customers" filters by city', () => admin.post('/api/saved_views', { table: 'Customer', label: 'Chennai customers', filters: CHENNAI, shared: true }))
    await step('an email rule is sent when the city becomes "Chennai"', () => admin.post('/api/save_row', { table: 'Email Rule', row: emailRule }))
    await step('the clerk asks what uses the city column', async () => {
      answer = await clerk.get<ColumnUses>(cityUses)
    })
    await step('"Chennai customers" is listed', () => expect(answer.uses.map((use) => use.name)).toEqual(['Chennai customers']))
    await step('the email rule is not named', () => expect(JSON.stringify(answer)).not.toMatch(/Chennai news|Email rule/))
    await step('the clerk is told that something they may not see also uses it', () => expect(answer.more).toBe(true))
  })
})
