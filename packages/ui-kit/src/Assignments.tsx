// EML-006 / UI-017: who a row is assigned to, the same in the Admin and on any app's page (#1658). Assigning adds
// a to-do to the person's own list and tells them. It reads and writes through the page's PlatformCalls (platform.ts).
import { useState } from 'react'
import type { NamedPerson } from 'shared'
import { buttonClasses } from './Button'
import { cardClasses } from './Card'
import { Writes } from './LookOnly'
import { PersonLabel } from './PersonLabel'
import { PersonPicker } from './RecordPicker'
import { rowCapabilitiesPath } from './Tags'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'

/** Where the people one row is assigned to are read. */
export const assignmentsPath = (table: string, row: string) => `/api/assignments/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** The people one row is assigned to, and a box to assign it to one more, found by name or email address, offered only
 *  when the server says this person may assign. Someone who may not assign sees the names, and nothing when there are none.
 *  `readOnly`: the Table does not offer assigning (a setting of the Table, not of the person). */
export function Assignments({ table, row, readOnly = false }: { table: string; row: string; readOnly?: boolean }) {
  const calls = usePlatform()
  // The path is the topic: every place showing this row's assignees draws a change.
  const path = assignmentsPath(table, row)
  const read = usePlatformRead<{ assignees: NamedPerson[] }>(path)
  const may = usePlatformRead<{ assign?: boolean }>(readOnly ? null : rowCapabilitiesPath(table, row))
  // Nothing is offered until the server has said yes.
  const offered = !readOnly && may.data?.assign === true
  const changed = usePlatformChange()
  const [assignTo, setAssignTo] = useState<{ id: string; label?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const assignees = read.data?.assignees

  async function assign() {
    setBusy(true)
    setError(null)
    try {
      await calls.post('/api/assign', { table, row_id: row, assign_to: assignTo!.id })
      setAssignTo(null)
      await changed(path)
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      setError((err as { status?: number }).status ? (err as Error).message : 'Assign failed')
    } finally {
      setBusy(false)
    }
  }

  // Drawn once there is something to show: names, the box, or that the names could not be read.
  if (!offered && !assignees?.length && !read.error) return null

  return (
    // While nobody is assigned it is one line: the words and the box.
    <div className={cardClasses(assignees?.length || read.error || error ? 'p-4' : 'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 px-4 py-2')} data-testid="assignments-panel">
      <div className={`text-xs font-semibold text-ink-subtle ${assignees?.length ? 'mb-2' : ''}`}>
        Assigned to
      </div>
      {read.error && <p role="alert" className="text-sm text-negative">Assignments could not be read.</p>}
      {Boolean(assignees?.length) && <ul className="mb-2 space-y-1">
        {assignees!.map((person, i) => (
          // The same person can be assigned twice: each is a to-do of its own.
          <li key={i} className="text-sm text-ink" data-testid="assignee">
            <PersonLabel rowId={person.id} name={person.name} label={person.label} canOpen={person.can_open} />
          </li>
        ))}
      </ul>}
      {offered && <Writes><div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <PersonPicker name="assign-to" label="Assign to" value={assignTo?.id ?? null} valueLabel={assignTo?.label} floating pickOnly
            onChange={(id, label) => setAssignTo(id ? { id, label } : null)} inputProps={{ 'aria-label': 'Assign to', 'data-testid': 'assign-to' }} />
        </div>
        <button
          onClick={assign}
          disabled={busy || !assignTo}
          className={buttonClasses({ variant: 'primary', className: 'disabled:opacity-40' })}
          data-testid="assign-submit"
        >
          Assign
        </button>
      </div></Writes>}
      {error && (
        <p className="mt-1 text-xs text-negative" data-testid="assign-error">
          {error}
        </p>
      )}
    </div>
  )
}
