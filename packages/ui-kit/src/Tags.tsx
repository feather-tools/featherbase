// UI-017: free-form tags on a row, the same in the Admin and on any app's page (#1653). It reads and writes
// through the page's PlatformCalls (platform.ts): the Admin's api there, the kit's page client on an app's page.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { tagKey } from 'shared'
import { touchTargetClasses } from './Button'
import { chipClasses, chipHue } from './Chip'
import { cx } from './cx'
import { Plus, X } from './icons'
import { Writes } from './LookOnly'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { standingError } from './platform-reads'
import { smallButtonClasses } from './record-list/parts'
import { anchorOf } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'
import { TagMenu, useTagCounted } from './TagMenu'

/** Where one row's tags are read. */
export const tagsPath = (table: string, row: string) => `/api/tags/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** What the person may do on one row, as the server says (`tag`, `comment`, `upload`, …; all false while viewing as
 *  someone). A kit component reads this rather than taking it as a prop. */
export const rowCapabilitiesPath = (table: string, row: string) => `/api/table/${encodeURIComponent(table)}/${encodeURIComponent(row)}:capabilities`

/** A tag, in its own colour everywhere. */
export const tagChipClasses = (tag: string) => cx(chipClasses({ hue: chipHue(tag), compact: true }), 'max-w-full !rounded-xl !whitespace-normal wrap-anywhere')

/** Why a change to the tags was refused. */
export const TagError = ({ children }: { children: ReactNode }) => <p role="alert" className="mt-1 text-xs text-negative" data-testid="tag-error">{children}</p>

/** The same tag, however it is spelled. */
const has = (tags: readonly string[], tag: string) => tags.some((t) => tagKey(t) === tagKey(tag))

/** One row's tags on a line of their own, a detail under its status: "+ Tag" opens the tags in use to pick from or add
 *  to, and × takes one off, which the line then says, with an Undo. A change is offered only when the server says this
 *  person may tag the row, which it does only where the Table offers tags; a row with none then shows nothing.
 *  `onChange` runs after each change, for a page that keeps the tags elsewhere too. */
export function Tags({ table, row, onChange, className }: { table: string; row: string; onChange?: () => void; className?: string }) {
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
  const counted = useTagCounted(table)
  const [menu, setMenu] = useState<Anchor | null>(null)
  const pill = useRef<HTMLButtonElement>(null)
  const [error, setError] = useState<string | null>(null)
  // What was just taken off, until it is back or the page is left; `path`, as another row may be shown here next, and
  // `id`, the tag itself, which may be called something else when it is put back.
  const [removed, setRemoved] = useState<{ path: string; tag: string; id?: string }[]>([])
  const toUndo = removed.filter((was) => was.path === path && !has(shown ?? [], was.tag))
  useEffect(() => setRemoved((all) => all.filter((was) => was.path !== path || !has(tags.data?.tags ?? [], was.tag))), [path, tags.data])
  const close = useCallback(() => setMenu(null), [])

  // The list goes along when a tag more moves "+ Tag" to another line.
  useLayoutEffect(() => setMenu((open) => {
    const now = open && pill.current ? anchorOf(pill.current) : open
    return now?.top === open?.top ? open : now
  }), [shown?.length])

  /** Changes are made one after another, in the order asked, also once the list is closed. */
  const last = useRef<Promise<unknown>>(Promise.resolve())
  const latest = useRef(shown)
  latest.current = shown
  function change(tag: string, by: 1 | -1, id?: string): Promise<boolean> {
    setError(null)
    const made = last.current.then(() => save(tag, by, id))
    last.current = made
    return made
  }
  /** Makes one change and draws it; false when it was refused, which the line then says. */
  async function save(tag: string, by: 1 | -1, id?: string): Promise<boolean> {
    // Asked twice, or done elsewhere meanwhile.
    if (latest.current && has(latest.current, tag) === (by === 1)) return true
    let spelled = tag, taken: string | undefined
    try {
      // The server answers with the spelling in use.
      if (by === 1) spelled = (await calls.post<{ tag: string }>('/api/tags', { table, row_id: row, tag, ...(id ? { tag_id: id } : {}) })).tag
      else taken = (await calls.delete<{ row_id?: string } | undefined>(`${path}/${encodeURIComponent(tag)}`))?.row_id
    } catch (err) {
      // A refusal says why in the platform's words; anything else was not answered.
      setError((err as { status?: number }).status ? (err as Error).message : by === 1 ? 'Add tag failed' : 'Remove tag failed')
      return false
    }
    counted(spelled, by)
    await changed(path)
    if (by === -1) setRemoved((all) => [...all, { path, tag, id: taken }])
    else if (id) setRemoved((all) => all.filter((was) => was.path !== path || was.id !== id))
    onChange?.()
    return true
  }

  // Nothing to show or offer, or not known yet: no empty line comes and goes.
  if (!shown?.length && !offered && !unreadable) return null

  return (
    <div role="group" aria-label="Tags" className={className} data-testid="tags-panel">
      {unreadable && <p role="alert" className="text-sm text-negative">Tags could not be read.</p>}
      {/* "+ Tag" and each × change something: marked, so that a page that only looks can stop them (LookOnly). */}
      <Writes>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex max-w-full flex-wrap items-center gap-2" data-testid="tag-list">
            {shown?.map((t) => (
              <span key={t} className={tagChipClasses(t)} data-chip={chipHue(t)} data-testid="tag-chip">
                {t}
                {offered && <button type="button" aria-label={`Remove ${t}`} className={touchTargetClasses('shrink-0 cursor-pointer hover:text-negative')}
                  // At once: Undo puts it back. The keyboard goes on from there, as this button goes with the tag.
                  onClick={() => { pill.current?.focus(); void change(t, -1) }}><X size={12} aria-hidden /></button>}
              </span>
            ))}
            {offered && <button ref={pill} type="button" aria-haspopup="dialog" aria-expanded={!!menu} data-testid="tag-add"
              className={cx(chipClasses({ hue: 'grey', compact: true }), 'cursor-pointer hover:bg-fill-hover focus-visible:outline-2 focus-visible:outline-focus')}
              onClick={(e) => { setMenu(menu ? null : anchorOf(e.currentTarget)); setError(null) }}><Plus size={12} aria-hidden />Tag</button>}
          </div>
          {offered && <div role="status" className="flex flex-wrap items-center gap-x-3 text-sm text-ink-muted empty:hidden" data-testid="tags-removed">
            {toUndo.map(({ tag, id }) => <span key={tagKey(tag)} className="wrap-anywhere">Removed “{tag}”<button type="button" aria-label={`Undo removing ${tag}`}
              className={smallButtonClasses('-my-0.5 !min-h-6 px-2', 'quiet')} onClick={() => { pill.current?.focus(); void change(tag, 1, id) }}>Undo</button></span>)}
          </div>}
        </div>
        {menu && offered && <TagMenu table={table} mine={shown ?? []} anchor={menu} opener={pill.current} error={error} change={change} onClose={close} />}
      </Writes>
      {error && !menu && <TagError>{error}</TagError>}
    </div>
  )
}
