// #2030: Tickets grew apart in three copies and is one app again. Each copy's last version upgrades to it.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it } from 'vitest'
import { checkUpgradeDeclarations, parseManifest } from '../src/runtime-packages'
import { migrationLedger, replayForward, type DeclaredTable } from '../src/runtime-migrations'

const { version, ...declaration } = JSON.parse(readFileSync(resolve(__dirname, '../../../example-apps/tickets/featherbase.json'), 'utf8'))
const manifest = parseManifest(declaration)
const steps = manifest.migrations
const packageName = '@featherbase/tickets'
const after = (id: string) => steps.slice(0, steps.findIndex(step => step.id === id) + 1)

/** The Tables as they stood at a version: today's, without the Columns added since. */
function tablesAt(at: string): DeclaredTable[] {
  const since = steps.slice(steps.findIndex(step => step.toVersion === at) + 1).flatMap(step => step.operations)
  const tables = structuredClone(manifest.tables)
  for (const op of since) {
    if (op.kind !== 'addColumn') throw new Error(`teach this test ${op.kind}`)
    const table = tables.find(t => t.name === op.table)!
    table.columns = table.columns.filter(c => c.column_name !== op.column.column_name)
  }
  expect(replayForward('tickets', tables, since)).toBeTruthy()
  return tables
}

it.each([
  ["the platform's own 0.2.39", '0.2.39', 'open_in_featherbase', [], ['one_page_and_urgent', 'records_open_in_featherbase', 'one_tickets_app']],
  ['the copy at 0.3.7', '0.3.7', 'ticket_icon', ['one_page_and_urgent'], ['records_open_in_featherbase', 'one_tickets_app']],
  ['the copy at 0.3.8', '0.3.8', 'ticket_comments', ['one_page', 'platform_address', 'comment_authors', 'one_conversation',
    'people_who_left', 'looks_that_follow_you', 'raised_for_someone', 'described_actions', 'open_in_featherbase'], ['one_tickets_app']],
])('%s upgrades to the one Tickets app', (_name, from, lastShared, ownSteps, runs) => {
  const ledger = [...migrationLedger(after(lastShared)), ...ownSteps.map(id => ({ id, checksum: 'f'.repeat(64) }))]
  const { pending } = checkUpgradeDeclarations('tickets',
    { version: from, manifest: { ...manifest, tables: tablesAt(from) }, packageName }, { version, manifest, packageName }, ledger)
  expect(pending.map(step => step.id)).toEqual(runs)
})
