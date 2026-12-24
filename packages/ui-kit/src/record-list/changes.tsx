// #1819: what was last done in a list, said in one line with its Undo.
import { useState } from 'react'
import { cx } from '../cx'
import { useToast } from '../Toast'
import { smallButtonClasses } from './parts'

/** What was done, in words, and how to take it back when it can be. */
export interface DoneChange { words: string; undo?: () => Promise<void> }

const NOT_ANSWERED = 'That did not go through. Try again.'

/** Makes changes and remembers the last one, for ChangeSaid. `after` reads the rows again, whether it went through or
 *  not. Why one did not is said in a toast. */
export function useChanges(after?: () => unknown) {
  const toast = useToast()
  const [said, say] = useState<DoneChange | null>(null)
  async function attempt(work: () => Promise<void>): Promise<boolean> {
    let went = true
    try { await work() } catch (error) {
      went = false
      toast({ tone: 'negative', message: (error as Error | null)?.message || NOT_ANSWERED })
    }
    await after?.()
    return went
  }
  return {
    said, say,
    run: (change: () => Promise<DoneChange>) => attempt(async () => say(await change())),
    async undo() {
      const undo = said?.undo
      say(null)
      if (undo) await attempt(undo)
    },
  }
}

type Row = { row_id: string }
type Values = Record<string, unknown>

/** The same change to several rows, or one that differs by row, with its Undo. Rows that get the same values go
 *  together: `save` is one request. `along`: columns the platform or the app changes with these, to be put back too. */
export async function changeRows<R extends Row>(rows: R[], values: Values | ((row: R) => Values), words: string,
  save: (ids: string[], values: Values) => Promise<unknown>, along: (columns: string[]) => string[] = () => []): Promise<DoneChange> {
  const each = rows.map((row) => ({ row, to: typeof values === 'function' ? values(row) : values })).filter(({ to }) => Object.keys(to).length > 0)
  const before = each.map(({ row, to }) => {
    const columns = Object.keys(to)
    return { id: row.row_id, to: Object.fromEntries([...new Set([...columns, ...along(columns)])].map((c) => [c, (row as Values)[c] ?? null])) }
  })
  const inTurn = async (all: { id: string; to: Values }[]) => {
    const together = new Map<string, string[]>()
    for (const { id, to } of all) together.set(JSON.stringify(to), [...(together.get(JSON.stringify(to)) ?? []), id])
    for (const [to, ids] of together) await save(ids, JSON.parse(to) as Values)
  }
  await inTurn(each.map(({ row, to }) => ({ id: row.row_id, to })))
  return { words, undo: () => inTurn(before) }
}

/** The line itself, at the bottom of the page: never beside something to click. */
export function ChangeSaid({ said, onUndo }: { said: DoneChange | null; onUndo: () => void }) {
  return (
    <div role="status" className={cx('flex shrink-0 items-center gap-2 bg-fill px-3.5 text-sm text-ink', said ? 'h-10' : 'h-0')}>
      {said && <span className="min-w-0 truncate" data-testid="said" title={said.words}>{said.words}</span>}
      {said?.undo && <button type="button" className={smallButtonClasses('!min-h-7 shrink-0 px-2', 'quiet')} onClick={onUndo} data-testid="undo">Undo</button>}
    </div>
  )
}
