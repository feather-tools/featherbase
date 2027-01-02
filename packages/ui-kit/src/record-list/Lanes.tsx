// #1819: the list as a board: a column for each group. Dropping a card on another column does what the grouping says.
import { useState, type DragEvent } from 'react'
import { cx } from '../cx'
import { EmptyState } from '../EmptyState'
import { GroupTitle, JustAdded, addedClasses, type DrawnList } from './Rows'
import { StarOf } from './stars'
import type { RecordGroup, RecordGrouping, RecordRow } from './types'

/** Room for a menu under a card dropped low on the page. */
const MENU_ROOM = 380

export function Lanes<R extends RecordRow>({ list, room, groups, open, added, onOpen, grouping }: DrawnList<R> & { grouping: RecordGrouping<R> }) {
  const [held, setHeld] = useState<R | null>(null), [over, setOver] = useState<string | null>(null)
  function drop(group: RecordGroup<R>, e: DragEvent) {
    e.preventDefault()
    const row = held, top = Math.min(e.clientY, window.innerHeight - MENU_ROOM)
    setHeld(null); setOver(null)
    if (row && !group.rows.some((r) => r.row_id === row.row_id)) grouping.drop?.(row, group, { left: e.clientX, top, bottom: top })
  }
  if (!groups.length) return <EmptyState {...list.empty} />
  return (
    <div className="grid min-h-0 flex-1 gap-2.5 overflow-x-auto px-3.5 pb-3.5 select-none" style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(9.5rem, 1fr))` }} data-testid="board">
      {groups.map((g) => (
        <section key={g.key} aria-label={g.title} data-testid="lane" className={cx('flex min-h-0 min-w-0 flex-col gap-2 overflow-y-auto rounded-xl p-2', over === g.key ? 'bg-action-tint' : 'bg-subtle')}
          onDragOver={(e) => { if (held) { e.preventDefault(); setOver(g.key) } }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null) }} onDrop={(e) => drop(g, e)}>
          <h3 className="m-0 flex min-h-7 shrink-0 items-center px-1"><GroupTitle group={g} /></h3>
          {g.rows.map((row) => {
            const id = row.row_id, here = open === id
            return (
              <div key={id} draggable={Boolean(grouping.drop) && (grouping.mayDrop?.(row) ?? true)} data-testid="tile" data-row={id} aria-current={here || undefined} data-added={added === id || undefined} onClick={onOpen && ((e) => onOpen(e, id))}
                className={cx('flex shrink-0 gap-2 rounded-lg px-3 py-2 text-sm shadow-[0_0_0_1px_var(--color-border)]', here ? 'bg-action-tint' : 'bg-surface', onOpen && 'cursor-pointer', held?.row_id === id && 'opacity-50', added === id && addedClasses(here))}
                onDragStart={(e) => { e.dataTransfer.setData('text/plain', id); e.dataTransfer.effectAllowed = 'move'; setHeld(row) }} onDragEnd={() => { setHeld(null); setOver(null) }}>
                {added === id && <JustAdded />}<div className="grid min-w-0 flex-1 gap-1.5">{list.card(row, room)}</div><StarOf list={list} row={row} className="flex h-5 shrink-0 items-center" />
              </div>
            )
          })}
        </section>
      ))}
    </div>
  )
}
