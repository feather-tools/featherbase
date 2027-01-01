// A column that needs another column of its Table filled first (`needs_column`,
// openspec change needs-column): an assignee that needs the project, say. One
// fixed behaviour, with no options:
//   - a save giving the column a new value while the needed column is empty is
//     refused, with a message on the column ("Pick a project first");
//   - a save that empties the needed column empties the column with it;
//   - a row that holds a value the needed column no longer allows saves with
//     it emptied, unless this save picked the value.
// The checks of where it is declared (neededColumnProblems) run for a Table's
// definition and for an app's declaration alike.
import { isEmptyFor, pickFirstMessage, prettifyLabel } from 'shared'
import { AppError } from './errors'
import { sameStoredValue } from './permissions'

type Column = { column_name: string; column_type: string; label?: string | null; reqd?: boolean | null; needs_column?: string | null }
type Row = Record<string, unknown>

const NO_VALUE = new Set(['Sub-table', 'Section Break', 'Column Break', 'Lookup', 'Count'])
const labelOf = (c: Column) => c.label || prettifyLabel(c.column_name)

/** What is wrong with the needed columns of a Table's columns, by the column that names one. */
export function neededColumnProblems(columns: readonly Column[]): Record<string, string> {
  const problems: Record<string, string> = {}
  const byName = new Map(columns.map((c) => [c.column_name, c]))
  for (const c of columns) {
    if (!c.needs_column) continue
    const needed = byName.get(c.needs_column)
    if (c.needs_column === c.column_name) problems[c.column_name] = `${labelOf(c)} cannot need itself`
    else if (!needed || NO_VALUE.has(needed.column_type))
      problems[c.column_name] = `${labelOf(c)} needs ${c.needs_column}, which is not a column of this Table`
    else if (NO_VALUE.has(c.column_type)) problems[c.column_name] = `${labelOf(c)} holds no value, so it cannot need another column`
    else if (c.reqd) problems[c.column_name] = 'A required column cannot need another column'
    else {
      // A chain that comes back to the column could never be filled.
      const through: string[] = []
      for (let next: Column | undefined = needed; next?.needs_column; next = byName.get(next.needs_column)) {
        if (next.needs_column === c.column_name) {
          problems[c.column_name] = `${labelOf(c)} needs itself, through ${[...through, labelOf(next)].join(', ')}`
          break
        }
        if (through.length > columns.length) break
        through.push(labelOf(next))
      }
    }
  }
  return problems
}

const isEmpty = (column: Column, value: unknown) => isEmptyFor(column.column_type, value)
const emptyValue = (column: Column) => (column.column_type === 'Check' ? false : null)

/**
 * Judge a row about to be saved, in place: refuse a value picked while its
 * needed column is empty, and empty one the needed column no longer allows.
 * `old` is the stored row, or null for a new one. Columns are judged in the
 * order they need each other, so emptying one empties the chain after it.
 * Returns the columns it emptied: the platform's change, which the save writes
 * even where the person may not write that column.
 */
export function applyNeededColumns(columns: readonly Column[], row: Row, old: Row | null): ReadonlySet<string> {
  const dependants = columns.filter((c) => c.needs_column)
  if (!dependants.length) return new Set()
  const byName = new Map(columns.map((c) => [c.column_name, c]))
  const errors: Record<string, string> = {}
  const emptied = new Set<string>()
  // Dependants of a column come after it: at most as many passes as columns.
  for (let pass = 0, changed = true; changed && pass <= dependants.length; pass++) {
    changed = false
    for (const c of dependants) {
      if (errors[c.column_name] || isEmpty(c, row[c.column_name])) continue
      const needed = byName.get(c.needs_column!)
      if (!needed || !isEmpty(needed, row[needed.column_name])) continue
      // As a form sends it back: a stored date or amount reads differently from the one sent, and is the same.
      const picked = old === null || !sameStoredValue(c.column_type, row[c.column_name], old[c.column_name])
      const neededEmptiedNow = emptied.has(needed.column_name) || (old !== null && !isEmpty(needed, old[needed.column_name]))
      if (picked && !neededEmptiedNow) {
        errors[c.column_name] = pickFirstMessage(labelOf(needed))
        continue
      }
      row[c.column_name] = emptyValue(c)
      emptied.add(c.column_name)
      changed = true
    }
  }
  if (Object.keys(errors).length) {
    const [first] = Object.values(errors)
    throw new AppError('ValidationError', first!, errors)
  }
  return emptied
}
