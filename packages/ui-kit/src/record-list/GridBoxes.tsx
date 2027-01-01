// #2009: the list as a grid: one side down, the other across, and in each box what its rows say together. It draws no row
// by itself, so it also holds a list too long to draw as lines.
import { useMemo, type ReactNode } from 'react'
import { cx } from '../cx'
import { EmptyState } from '../EmptyState'
import { boxesOf } from './rules'
import type { RecordGrid, RecordListPieces, RecordRow } from './types'

const TONES = { positive: 'bg-positive-tint', caution: 'bg-caution-tint', negative: 'bg-negative-tint' } as const
const PRESS = 'cursor-pointer border-0 p-0 [font:inherit] text-inherit focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus'
const HEAD = 'bg-surface text-[12.5px] font-semibold text-ink-muted'

export function GridBoxes<R extends RecordRow>({ list, grid, rows, searching }: { list: RecordListPieces<R>; grid: RecordGrid<R>; rows: R[]; searching: boolean }) {
  const { down, across, total } = grid, boxes = useMemo(() => boxesOf(rows, down, across), [rows, down, across])
  if (!rows.length) return searching ? <EmptyState title="Nothing matches" body="Try fewer words, or press Escape to see the whole list." /> : <EmptyState {...list.empty} />
  const name = (words: string, at: Parameters<NonNullable<typeof grid.onPick>>[0], className: string): ReactNode => (grid.onPick
    ? <button type="button" title={words} onClick={() => grid.onPick!(at)} className={cx(PRESS, 'max-w-full bg-transparent hover:!text-ink hover:underline', className)}>{words}</button> : <span title={words} className={className}>{words}</span>)
  const box = (key: string, rows: R[], at: { down?: string; across?: string }, whole?: boolean) => {
    const tone = rows.length ? grid.tone?.(rows) : undefined, says = rows.length ? grid.says(rows) : <span className="text-ink-subtle">—</span>
    const look = cx('flex h-8 w-full items-center justify-center rounded-md text-[13px] tabular-nums', whole && 'font-semibold', tone ? TONES[tone] : whole ? 'bg-subtle' : 'bg-transparent')
    const where = [at.down ?? total, at.across ?? total].filter(Boolean).join(', ')
    return <td key={key} className="p-0.5" data-testid="box" data-tone={tone}>{rows.length && grid.onPick && (at.down || at.across)
      ? <button type="button" title={where} onClick={() => grid.onPick!(at)} className={cx(PRESS, look, 'hover:shadow-[inset_0_0_0_1px_var(--color-focus)]')}><span className="sr-only">{where}: </span>{says}</button> : <span className={look}>{says}</span>}</td>
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto px-3 pb-2" data-testid="grid">
      <table className="w-full table-fixed border-separate border-spacing-0 text-ink" style={{ minWidth: `calc(12rem + ${boxes.across.length + (total ? 1 : 0)} * 5rem)` }}>
        <caption className="sr-only">{list.label}: {down.label} by {across.label}</caption>
        <colgroup><col className="w-48" />{boxes.across.map((a) => <col key={a} />)}{total && <col />}</colgroup>
        <thead className="sticky top-0 z-10">
          <tr>
            <th scope="col" className={cx(HEAD, 'sticky left-0 z-[1] h-10 px-2 text-left')}>{down.label}</th>
            {boxes.across.map((a) => <th key={a} scope="col" className={cx(HEAD, 'px-0.5 text-center leading-tight')}>{name(a, { across: a }, 'line-clamp-2 break-words text-center mx-auto')}</th>)}
            {total && <th scope="col" className={cx(HEAD, 'px-0.5 text-center')}>{total}</th>}
          </tr>
        </thead>
        <tbody>
          {boxes.down.map((d) => (
            <tr key={d} data-testid="grid-row">
              <th scope="row" className="sticky left-0 z-[1] bg-surface px-2 text-left text-sm font-medium">{name(d, { down: d }, 'block truncate text-left')}</th>
              {boxes.across.map((a) => box(a, boxes.at(d, a), { down: d, across: a }))}
              {total && box('', boxes.ofDown(d), { down: d }, true)}
            </tr>
          ))}
        </tbody>
        {total && <tfoot className="sticky bottom-0 z-10">
          <tr data-testid="grid-total" className="bg-surface">
            <th scope="row" className="sticky left-0 z-[1] bg-surface px-2 text-left text-sm font-semibold">{total}</th>
            {boxes.across.map((a) => box(a, boxes.ofAcross(a), { across: a }, true))}
            {box('', rows, {}, true)}
          </tr>
        </tfoot>}
      </table>
    </div>
  )
}
