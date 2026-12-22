// #1694: made-up versions of test-apps/other whose upgrade steps carry the
// settings the parser started keeping with #1587, for the step checksum tests.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { checksum } from '../src/runtime-migrations'

const base = () => JSON.parse(readFileSync(resolve(__dirname, '../../../test-apps/other/featherbase.json'), 'utf8'))

const logTable = (label = 'Note', trackChanges = false) => ({
  name: 'other.log', label: 'Log', module: 'Other', track_changes: trackChanges, sort_column: 'note', sort_order: 'asc',
  columns: [{ column_name: 'note', column_type: 'Data', label, description: null }],
})
const addLog = (label?: string, trackChanges?: boolean) => ({ id: 'add_log', fromVersion: '0.0.1', toVersion: '0.0.2',
  operations: [{ kind: 'addTable', table: logTable(label, trackChanges) }] })
const notes = { column_name: 'notes', label: 'Notes', column_type: 'Text' }
const addNotes = { id: 'add_notes', fromVersion: '0.0.2', toVersion: '0.0.3', operations: [{ kind: 'addColumn', table: 'other.task', column: notes }] }

/** featherbase.json of 0.0.2 (adds other.log) or 0.0.3 (also adds a column to other.task). `edit` changes the
 *  0.0.2 step and the Table it declares alike, as an author editing a released step would. */
export function otherVersion(version: '0.0.2' | '0.0.3', edit: { label?: string; trackChanges?: boolean } = {}) {
  const manifest = base()
  const { columns, ...log } = logTable(edit.label, edit.trackChanges)
  manifest.version = version
  manifest.tables.push({ ...log, columns: columns.map(({ description: _none, ...column }) => column) })
  manifest.migrations = [addLog(edit.label, edit.trackChanges)]
  if (version === '0.0.3') {
    manifest.tables[0].columns.push(notes)
    manifest.migrations.push(addNotes)
  }
  return manifest
}

/** The 0.0.2 step as the platform before #1587 recorded it: its parser dropped the Table's list order and
 *  history setting, and a null description, so the step it hashed held none of them. */
export function addLogAsBefore1587() {
  const { track_changes: _t, sort_column: _c, sort_order: _o, columns, ...table } = logTable()
  return { ...addLog(), operations: [{ kind: 'addTable', table: { ...table, columns: columns.map(({ description: _d, ...c }) => c) } }] }
}
/** The same step as the platform from #1587 to #1694 recorded it: the settings kept, the null description dropped. */
export function addLogAsSince1587() {
  const { columns, ...table } = logTable()
  return { ...addLog(), operations: [{ kind: 'addTable', table: { ...table, columns: columns.map(({ description: _d, ...c }) => c) } }] }
}
export const ledgerOf = (...steps: { id: string }[]) => steps.map(step => ({ id: step.id, checksum: checksum(step) }))
