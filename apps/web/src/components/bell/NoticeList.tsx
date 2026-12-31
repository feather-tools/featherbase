import { useEffect, useRef, type ReactNode } from 'react'
import { Bell as BellIcon, Button, EmptyState, Notice as Message, RecordPagesProvider, Skeleton, Writes, buttonClasses, fmtCount, fmtDayHeading, timelineDayKey } from '@featherbase/ui-kit'
import { useRecordPagesInTheFrame } from '../OpenInApp'
import { NoticeRow, type RowActions } from './NoticeRow'
import type { Bell } from './notices'

/** The heading, with how many are unread, Mark All As Read and, after it, Undo. The buttons that go away as they are
 *  pressed hand the keyboard on. `end`: what ends its line; `children`:
 *  what stands under it. */
export function NoticeHead({ bell, brief = false, end, children }: { bell: Bell; brief?: boolean; end?: ReactNode; children?: ReactNode }) {
  const head = useRef<HTMLDivElement>(null)
  const mayMark = bell.list?.mayMark && bell.unread > 0
  const handsOn = useRef(false)
  useEffect(() => {
    if (!handsOn.current) return
    const next = head.current?.querySelector<HTMLElement>(bell.marked ? '[data-undo]' : '[data-all]')
    if (next) { handsOn.current = false; next.focus() }
  }, [bell.marked, mayMark])
  return (
    <div ref={head} className="shrink-0">
      <div className={brief ? 'flex items-center gap-2 pt-2 pr-2 pb-1 pl-4' : 'flex min-h-[3.375rem] items-center gap-2 pt-3 pr-3 pb-2 pl-5'}>
        <h2 className={brief ? 'text-sm font-semibold' : 'text-base font-semibold'}>Notifications</h2>
        {bell.unread > 0 && <span className="text-[13px] whitespace-nowrap text-ink-muted">{fmtCount(bell.unread)} unread</span>}
        <span className="ml-auto" />
        {mayMark && (
          <Writes>
            <button type="button" data-all onClick={() => { handsOn.current = true; bell.markAll() }} className={buttonClasses({ variant: 'quiet', className: 'min-h-8 px-2 text-[13px] whitespace-nowrap' })}>Mark All As Read</button>
          </Writes>
        )}
        {end}
      </div>
      {children}
      {bell.marked && (
        <div role="status" className="mx-3 mb-2 flex items-center justify-between rounded-control bg-subtle px-3 py-1 text-[13px] text-ink-muted">
          {fmtCount(bell.marked.count)} marked as read
          <Writes>
            <button type="button" data-undo onClick={() => { handsOn.current = true; bell.marked!.undo() }} className={buttonClasses({ variant: 'quiet', className: 'min-h-7 px-2 text-[13px]' })}>Undo</button>
          </Writes>
        </div>
      )}
      {bell.refused && <div role="alert" className="mx-3 mb-2 rounded-control bg-negative-tint px-3 py-2 text-[13px] text-negative">{bell.refused}</div>}
    </div>
  )
}

/** The notices: by day in the list, the newest five on the card. Or that they are being read, could not be, or that there
 *  are none yet. `noneLeft`: where the keyboard goes once the last tick is used. */
export function NoticeList({ bell, brief = false, noneLeft, ...actions }: { bell: Bell; brief?: boolean; noneLeft?: () => void } & Pick<RowActions, 'visit'>) {
  const pageFor = useRecordPagesInTheFrame()
  const rows = useRef<HTMLDivElement>(null)
  const { list } = bell
  if (bell.failed === true) return (
    <div className="p-3"><Message tone="negative">Your notifications could not be read. <Button onClick={bell.again}>Try Again</Button></Message></div>
  )
  if (!list) return <Skeleton label="Loading your notifications" lines={brief ? 5 : 8} className="px-4 py-3" />
  if (!list.notices.length) return <EmptyState icon={BellIcon} title="Nothing Yet" body="When someone asks you something, hands you work or answers you, it shows here." />

  const acts: RowActions = {
    ...actions, opened: bell.markRead,
    // The tick goes with the press, so the keyboard goes on from the next one.
    tick: list.mayMark ? (notice) => {
      const ticks = [...rows.current!.querySelectorAll<HTMLElement>('[data-tick]')]
      const at = ticks.findIndex((tick) => tick === (tick.getRootNode() as Document | ShadowRoot).activeElement)
      const next = ticks[at + 1] ?? ticks[at - 1]
      bell.markRead(notice)
      if (at < 0) return
      if (next) next.focus(); else noneLeft?.()
    } : undefined,
  }
  const row = (notice: (typeof list.notices)[number]) => <NoticeRow key={notice.id} notice={notice} brief={brief} {...acts} />
  const days = new Map<string, typeof list.notices>()
  for (const notice of list.notices) {
    const day = timelineDayKey(new Date(notice.at))
    days.set(day, [...(days.get(day) ?? []), notice])
  }
  return (
    <RecordPagesProvider pageFor={pageFor} offer={false}>
      <div ref={rows}>
        {brief ? <ul>{list.notices.slice(0, 5).map(row)}</ul> : [...days].map(([day, notices]) => (
          <section key={day}>
            <h3 className="flex items-center gap-3 px-3 pt-3 pb-1.5 text-[13px] font-semibold text-ink after:h-px after:flex-1 after:bg-ink/10">{fmtDayHeading(new Date(notices[0]!.at))}</h3>
            <ul>{notices.map(row)}</ul>
          </section>
        ))}
        {bell.failed === 'rest' && <div className="p-3"><Message tone="negative">The rest could not be read. <Button onClick={bell.again}>Try Again</Button></Message></div>}
      </div>
    </RecordPagesProvider>
  )
}
