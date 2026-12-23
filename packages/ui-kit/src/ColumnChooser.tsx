// #738: Choose Columns: which columns one person's list shows, on top of the Table's own. #1665: the UI kit's, so a
// package's list offers it as the Admin's does. The list keeps the choice; this only draws and changes it.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { buttonClasses, touchRowClasses } from './Button'
import { raisedClasses } from './Card'
import { dataColumns, isShown, listLeader, switchColumn, type ColumnArrangement, type ListColumnDef, type ListTableMeta } from './list-columns'

// #738: a Show columns row is thumb-sized at phone width even under a mouse
// (a narrowed window still draws the phone layout), as on any touch screen.
const PHONE_ROW = 'max-sm:min-h-touch'

/** The menu (#738): the Table's list columns first, then every other column the person may read; the column the list
 *  leads with (its title, else Row ID, #792) is always on. Placed under the box it stands in, which is `relative`. */
export function ColumnChooser({ meta, defaults, arrangement, disabled = false, onChange, onClose }: {
  meta: ListTableMeta
  /** The columns the list starts from: the Table's, with its default view's (listDefaultsWith). */
  defaults: Set<string>
  arrangement: ColumnArrangement
  /** Not before this person's saved columns are here, so a switch never replaces choices it could not see yet. */
  disabled?: boolean
  onChange: (next: Required<ColumnArrangement>) => void
  onClose: () => void
}) {
  // #738: it grows into the space below its button and no further, so it ends on screen; it scrolls inside only when
  // that is short.
  const box = useRef<HTMLDivElement>(null)
  const [max, setMax] = useState<number | undefined>(undefined)
  useLayoutEffect(() => {
    const fit = () => setMax(Math.max(160, window.innerHeight - box.current!.getBoundingClientRect().top - 12))
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [])
  // Closed as every menu is: Escape, or a press outside it.
  const close = useRef(onClose)
  close.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current() }
    const onPress = (e: Event) => { if (!box.current?.contains(e.target as Node)) close.current() }
    document.addEventListener('keydown', onKey)
    document.addEventListener('pointerdown', onPress)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPress) }
  }, [])
  const leading = listLeader(meta)
  const choices = dataColumns(meta).filter((c) => c !== leading)
  const others = choices.filter((c) => !defaults.has(c.column_name))
  const choice = (col: ListColumnDef) => {
    const on = isShown(col.column_name, defaults, arrangement)
    return (
      <label key={col.column_name} className={touchRowClasses(`flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-subtle ${PHONE_ROW}`)}>
        <input type="checkbox" checked={on} disabled={disabled} data-testid={`list-col-toggle-${col.column_name}`}
          onChange={() => onChange(switchColumn(meta, arrangement, col.column_name, !on, defaults))} />
        {col.label ?? col.column_name}
      </label>
    )
  }
  return (
    <div
      // #581: on a phone the button starts the wrapped toolbar,
      // so the pop-up opens from its left edge; from sm up it
      // lines up with the button's right edge as before.
      ref={box}
      role="group"
      aria-label="Choose Columns"
      className={raisedClasses('absolute left-0 top-full z-10 mt-1 max-h-[calc(100dvh-12rem)] w-52 max-w-[calc(100vw-2rem)] overflow-y-auto p-2 sm:left-auto sm:right-0')}
      style={max ? { maxHeight: max } : undefined}
      data-testid="list-columns-popup"
    >
      {/* The leading column names each row, so it is always on. */}
      <label className={touchRowClasses(`flex items-center gap-2 rounded px-2 py-1 text-sm text-ink-muted ${PHONE_ROW}`)}>
        <input type="checkbox" checked disabled data-testid={`list-col-toggle-${leading?.column_name ?? 'row_id'}`} />
        {leading ? (leading.label ?? leading.column_name) : 'Row ID'}
      </label>
      {choices.filter((c) => defaults.has(c.column_name)).map(choice)}
      {others.length > 0 && (
        <div className="mt-1 px-2 pb-1 pt-2 text-xs text-ink-subtle" data-testid="list-columns-divider">
          Not in the list by default
        </div>
      )}
      {others.map(choice)}
      <div className="mt-1 flex justify-end">
        <button type="button" className={buttonClasses()} data-testid="list-columns-done" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}
