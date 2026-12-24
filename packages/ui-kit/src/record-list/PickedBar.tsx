// #1819: what can be done to the picked rows, in the place of the headings: both are as tall, so the list stays still.
// How many there are and the way to let go of them are always whole. A page hands over its own buttons, whatever they
// are; those that don't fit are out of sight, and the menu "More" lists them and presses them. So they do there what
// they do in the line, with nothing for the page to say.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { cx } from '../cx'
import { ChevronDown, X } from '../icons'
import { IconButton, smallButtonClasses, type RangeSelection } from './parts'
import { ChoiceMenu, anchorOf, type PickOption } from './PickMenu'
import type { Anchor, RecordGroup, RecordListPieces, RecordRow } from './types'

/** Between two actions, and what "More" takes, in pixels: with its word, or as three dots where not even that fits. */
const GAP = 6, MORE = 72, DOTS = 32

const pressable = (action: Element) => (action.matches('button,a') ? action : action.querySelector('button,a')) as HTMLElement | null

/** The menu of the actions that did not fit. It is drawn outside what sticks to the top of the list, which is under the
 *  open record. */
export function useMoreMenu(): { menu: ReactNode; onMore: (from: HTMLElement, actions: HTMLElement[]) => void } {
  const [open, setOpen] = useState<{ at: Anchor; from: HTMLElement; actions: HTMLElement[] } | null>(null)
  const close = () => { open?.from.focus(); setOpen(null) }
  const options = open?.actions.map((action): PickOption => {
    const icon = action.querySelector('svg')
    return {
      label: action.getAttribute('aria-label') ?? action.textContent!.trim(), bad: action.classList.contains('text-negative'), disabled: (action as HTMLButtonElement).disabled,
      icon: icon && <span className="flex" ref={(place) => { place?.replaceChildren(icon.cloneNode(true)) }} />,
    }
  })
  return {
    onMore: (from, actions) => setOpen({ at: anchorOf(from), from, actions }),
    menu: open && <ChoiceMenu anchor={open.at} label="More" options={options!} onClose={() => setOpen(null)} onPick={(_, i) => { close(); open.actions[i]!.click() }} />,
  }
}

export function PickedBar<R extends RecordRow>({ list, groups, selection, onMore }: { list: RecordListPieces<R>; groups: RecordGroup<R>[]; selection: RangeSelection; onMore: ReturnType<typeof useMoreMenu>['onMore'] }) {
  const rows = groups.flatMap((g) => g.rows).filter((row) => selection.selected.has(row.row_id))
  const place = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null)
  const [over, setOver] = useState<'none' | 'some' | 'dots'>('none')

  function fit() {
    const room = place.current!.clientWidth, actions = [...line.current!.children] as HTMLElement[]
    const wide = actions.map((action) => action.offsetWidth + GAP), all = wide.reduce((sum, each) => sum + each, -GAP)
    const dots = room < MORE, left = room - (dots ? DOTS : MORE)
    let used = 0, full = false
    actions.forEach((action, i) => {
      // From the first that does not fit on, so their order stays. What cannot be pressed has no line in a menu.
      full ||= all > room && used + wide[i]! > left
      const out = full && Boolean(pressable(action))
      action.toggleAttribute('data-over', out)
      if (!out) used += wide[i]!
    })
    setOver(!full ? 'none' : dots ? 'dots' : 'some')
  }
  // The page's buttons may be others each time it is drawn.
  useLayoutEffect(fit)
  useLayoutEffect(() => {
    if (typeof ResizeObserver === 'undefined') return
    const watch = new ResizeObserver(fit)
    watch.observe(place.current!)
    return () => watch.disconnect()
  }, [])

  return (
    <div className="flex min-w-0 flex-1 items-center gap-1.5 text-sm" data-testid="selection-bar">
      <b className="mr-1 shrink-0 font-semibold whitespace-nowrap text-ink">{selection.selected.size} selected</b>
      <div ref={place} className="flex min-w-0 flex-1 items-center gap-1.5" data-testid="picked-actions">
        {/* One that is over stands unseen where "More" is, so that a menu it opens is there too. */}
        <div ref={line} className="relative flex items-center gap-1.5 [&>*]:shrink-0 [&>[data-over]]:invisible [&>[data-over]]:absolute [&>[data-over]]:left-full">{list.picked!({ rows, clear: selection.clear })}</div>
        {over !== 'none' && <button type="button" aria-label="More" aria-haspopup="menu" data-testid="more-actions" className={smallButtonClasses(cx('shrink-0 gap-1 !min-h-7 !text-[13px]', over === 'dots' ? '!min-w-0 !px-1.5' : '!px-2'))}
          onClick={(e) => onMore(e.currentTarget, [...line.current!.querySelectorAll(':scope > [data-over]')].map((action) => pressable(action)!))}>{over === 'dots' ? <span aria-hidden>{'\u2026'}</span> : <>More<ChevronDown size={14} aria-hidden /></>}</button>}
      </div>
      <IconButton label="Clear the selection" testid="clear" onClick={selection.clear}><X size={16} aria-hidden /></IconButton>
    </div>
  )
}
