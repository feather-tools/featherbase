// needs-column (#1720, #1850): a field that needs another column filled first waits, greyed out, while that column is
// empty, and is emptied with it, as the save does (apps/server/src/needs-column.ts). The one rule for every form: the
// Admin's (FieldControl) and the one an app's page draws (ColumnField, TableForm).
import { isEmptyFor, pickFirstMessage, prettifyLabel } from 'shared'

interface Column { column_name: string; column_type: string; label?: string | null; needs_column?: string | null }

/** The column this one waits for: the one it needs, while that is empty in the row's values. */
export function waitsFor<C extends Column>(columns: readonly C[], column: Column, values: Record<string, unknown>): C | undefined {
  const needed = column.needs_column ? columns.find((c) => c.column_name === column.needs_column) : undefined
  return needed && isEmptyFor(needed.column_type, values[needed.column_name]) ? needed : undefined
}

/** The columns that need this one, and those that need them, in turn. */
function dependantsOf(columns: readonly Column[], name: string, seen = new Set<string>()): Column[] {
  return columns.filter((c) => c.needs_column === name && !seen.has(c.column_name)).flatMap((c) => {
    seen.add(c.column_name)
    return [c, ...dependantsOf(columns, c.column_name, seen)]
  })
}

/** What a change to a column empties with it: nothing unless the change empties it; then every field that waits for
 *  it, and theirs in turn. */
export function emptiedWith(columns: readonly Column[], name: string, next: unknown): Record<string, unknown> {
  const changed = columns.find((c) => c.column_name === name)
  if (!changed || !isEmptyFor(changed.column_type, next)) return {}
  return Object.fromEntries(dependantsOf(columns, name).map((c) => [c.column_name, c.column_type === 'Check' ? false : null]))
}

/** Under a waiting field, what to fill first: "Pick a project first". */
export function WaitsNote({ id, column, needed, translate = (text) => text }: {
  id: string; column: string; needed: Column; translate?: (text: string) => string
}) {
  return (
    <p id={id} className="mt-1 text-xs text-ink-subtle" data-testid={`waits-${column}`}>
      {translate(pickFirstMessage(needed.label || prettifyLabel(needed.column_name)))}
    </p>
  )
}
