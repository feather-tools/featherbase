// UI-017: free-form tags on a row, the same in the Admin and on any app's page (#1653). It reads and writes
// through the page's PlatformCalls (platform.ts): the Admin's api there, the kit's page client on an app's page.
import { useState } from 'react'
import { buttonClasses, touchTargetClasses } from './Button'
import { cardClasses } from './Card'
import { inputClasses } from './Field'
import { pillClasses } from './StatusPill'
import { Writes } from './LookOnly'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { standingError } from './platform-reads'

/** Where one row's tags are read. */
export const tagsPath = (table: string, row: string) => `/api/tags/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** What the person may do on one row, as the server says (`tag`, `comment`, `upload`, …; all false while viewing as
 *  someone). A kit component reads this rather than taking it as a prop. */
export const rowCapabilitiesPath = (table: string, row: string) => `/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}:capabilities`

/** One row's tags: add one with Enter or Add, remove one with its ×, offered only when the server says this person may
 *  tag the row, which it does only where the Table offers tags. A row with none then shows nothing. `onChange` runs
 *  after each change, for a page that keeps the tags elsewhere too. */
export function Tags({ table, row, onChange }: { table: string; row: string; onChange?: () => void }) {
  const calls = usePlatform()
  // The row's own tags path is the topic: every place showing them, the platform's bar included, draws a change.
  const path = tagsPath(table, row)
  const tags = usePlatformRead<{ tags: string[] }>(path, { live: { table, row } })
  const may = usePlatformRead<{ tag?: boolean }>(rowCapabilitiesPath(table, row))
  // Refused now, though read before: what was shown goes (standingError keeps it through a dropped connection).
  const unreadable = standingError(tags.data, tags.error)
  const shown = unreadable ? undefined : tags.data?.tags
  // Nothing is offered until the server has said yes.
  const offered = !unreadable && may.data?.tag === true
  const changed = usePlatformChange()
  const [draft, setDraft] = useState('')
  const [error, setError] = useState<string | null>(null)

  async function add() {
    const tag = draft.trim()
    if (!tag) return
    setError(null)
    try {
      await calls.post('/api/tags', { table, row_id: row, tag })
      setDraft('')
      await changed(path)
      onChange?.()
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      setError((err as { status?: number }).status ? (err as Error).message : 'Add tag failed')
    }
  }

  async function remove(tag: string) {
    // The × is a small glyph inside the chip; a slip must not silently delete a tag.
    if (!window.confirm(`Remove the tag “${tag}”?`)) return
    setError(null)
    try {
      await calls.delete(`${path}/${encodeURIComponent(tag)}`)
      await changed(path)
      onChange?.()
    } catch (err) {
      setError((err as { status?: number }).status ? (err as Error).message : 'Remove tag failed')
    }
  }

  // Nothing to show or offer, or not known yet: no empty box comes and goes.
  if (!shown?.length && !offered && !unreadable) return null

  return (
    <div className={cardClasses('p-4')} data-testid="tags-panel">
      <div className="mb-2 text-xs font-semibold text-ink-subtle">
        Tags
      </div>
      {unreadable && <p role="alert" className="text-sm text-negative">Tags could not be read.</p>}
      {/* The add box and each × change something: marked, so that a page that only looks can stop them (LookOnly). */}
      <Writes>
      <div className="mb-2 flex flex-wrap gap-2" data-testid="tag-list">
        {shown?.length === 0 && (
          <span className="text-xs text-ink-subtle">No tags</span>
        )}
        {shown?.map((t) => (
          <span
            key={t}
            className={pillClasses('max-w-full bg-action-tint whitespace-normal wrap-anywhere text-action')}
            data-testid="tag-chip"
          >
            {t}
            {offered && <button
              onClick={() => remove(t)}
              aria-label={`Remove ${t}`}
              className={touchTargetClasses('ml-1 text-action hover:text-negative')}
            >
              ×
            </button>}
          </span>
        ))}
      </div>
      {offered && <div className="flex items-center gap-1">
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Add tag…"
          className={inputClasses('flex-1')}
          data-testid="tag-input"
        />
        <button onClick={add} disabled={!draft.trim()} className={buttonClasses({ className: 'disabled:opacity-40' })} data-testid="tag-add">
          Add
        </button>
      </div>}
      </Writes>
      {error && (
        <p className="mt-1 text-xs text-negative" data-testid="tag-error">
          {error}
        </p>
      )}
    </div>
  )
}
