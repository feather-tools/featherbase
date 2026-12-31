import type { MouseEvent, ReactNode } from 'react'
import type { Notice } from 'shared'
import { Check, CircleHelp, PersonLabel, RecordLink, Writes, cx, fmtInstant, fmtShortDay, fmtTimeOfDay, fmtTimelineDay, iconButtonClasses } from '@featherbase/ui-kit'

/** What a row does, the same on the card and in the list. */
export interface RowActions {
  /** Where a link in a row leads, by the frame's own way there. */
  visit: (href: string) => void
  /** The notice was opened: here, in a new tab or in a new window. */
  opened: (notice: Notice) => void
  /** Undefined where nothing may be marked. */
  tick?: (notice: Notice) => void
}

const plainClick = (e: MouseEvent) => !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)

/** One notice: who it is from and when, what happened, and what it is about. Pressing anywhere on it presses that link.
 *  `brief`: the card's, where what happened takes one line and the rest is left to the list. */
export function NoticeRow({ notice, brief = false, visit, opened, tick }: { notice: Notice; brief?: boolean } & RowActions) {
  const [before, after] = notice.words
  const about = notice.link && <About link={notice.link} visit={visit} opened={() => opened(notice)} />
  const words = after === undefined ? before : <>{before}{about}{after}</>
  const press = (e: MouseEvent<HTMLElement>) => {
    if ((e.target as Element).closest('a, button')) return
    e.currentTarget.querySelector<HTMLAnchorElement>('[data-about] a')?.click()
  }
  const dot = <span className={cx('size-2 rounded-full', brief ? 'mt-1' : 'mt-1.5', !notice.read && 'bg-action')}>{!notice.read && <span className="sr-only">Unread</span>}</span>
  const kind = notice.asks && <><CircleHelp aria-hidden size={14} className="mr-1.5 inline-block align-[-0.125rem] text-chip-violet-ink" /><span className="sr-only">Question </span></>
  const tone = notice.read ? 'text-ink-muted' : 'font-medium text-ink'
  return (
    <li data-testid="notice" onClick={press}
      className={cx('group grid gap-x-2.5 rounded-control pr-1 pl-3 has-[[data-about]_a]:cursor-pointer has-[[data-about]_a]:hover:bg-hover',
        brief ? 'grid-cols-[0.5rem_minmax(0,1fr)_1.75rem] py-1.5 text-[13px] leading-[1.125rem]' : 'grid-cols-[0.5rem_4rem_minmax(0,1fr)_1.75rem] py-2 text-sm')}>
      {dot}
      {!brief && <When at={notice.at} className="text-[13px] whitespace-nowrap text-ink-subtle" />}
      <div className="min-w-0">
        <div className={cx('text-ink-muted', brief ? 'flex text-xs' : 'text-[13px]')}>
          <span data-part="who" className={brief ? 'min-w-0 truncate' : undefined}><From from={notice.from} brief={brief} visit={visit} /></span>
          {brief && <span className="shrink-0 whitespace-pre"> · <When at={notice.at} withDay /></span>}
        </div>
        <div className={cx('mt-0.5', brief ? 'truncate' : 'wrap-anywhere', tone)}>
          {kind}<span data-part="words">{words}</span>{brief && after === undefined && about && <> · {about}</>}
        </div>
        {!brief && notice.more && <div data-part="more" className="mt-0.5 line-clamp-3 text-[13px] whitespace-pre-line wrap-anywhere text-ink-muted">{notice.more}</div>}
        {!brief && after === undefined && about && <div data-part="link" className="mt-0.5 text-[13px] wrap-anywhere">{about}</div>}
      </div>
      {tick && !notice.read && (
        <Writes>
          <button type="button" title="Mark As Read" aria-label={`Mark as read: ${named(notice)}`} data-tick onClick={() => tick(notice)}
            // Shown with the row under the pointer or the keyboard; always where the row itself opens nothing, or nothing hovers.
            className={iconButtonClasses(cx('size-7 hover:bg-fill-hover focus-visible:opacity-100 pointer-coarse:size-control pointer-coarse:opacity-100', notice.link ? 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100' : ''))}>
            <Check aria-hidden size={16} />
          </button>
        </Writes>
      )}
    </li>
  )
}

/** A notice in words alone, to tell one tick from another. */
const named = ({ words: [before, after = ''], link }: Notice) =>
  after === '' && !link ? before : `${before}${after ? '' : ' '}${link ? ('record' in link ? link.record.title : link.page.label) : ''}${after}`.replace(/\s+/g, ' ').trim()

/** The record or page it is about; plain text for a page the reader can't open. */
function About({ link, visit, opened }: { link: NonNullable<Notice['link']>; visit: (href: string) => void; opened: () => void }) {
  let to: ReactNode
  if ('record' in link) to = <RecordLink table={link.record.table} rowId={link.record.row_id} name={link.record.title} onNavigate={visit} />
  else if (link.page.href === null) to = link.page.label
  else {
    const { href, label } = link.page
    to = (
      <a href={href} onClick={(e) => { if (plainClick(e)) { e.preventDefault(); visit(href) } }}
        className="rounded-control font-medium text-action underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-focus">{label}</a>
    )
  }
  // Heard on the way down: however the link is opened, the notice is marked before the page is left.
  const on = (e: MouseEvent) => { if ((e.target as Element).closest('a')) opened() }
  return <span data-about onClickCapture={on} onAuxClickCapture={(e) => { if (e.button === 1) on(e) }}>{to}</span>
}

function From({ from, brief, visit }: { from: Notice['from']; brief: boolean; visit: (href: string) => void }) {
  if (!from.id) return <b className="font-semibold">{from.name}</b>
  return (
    <>
      {from.tester && <><RecordLink table="Person" rowId={from.tester.id} name={from.tester.name} canOpen={from.tester.can_open} onNavigate={visit} />, acting as </>}
      {brief
        ? <RecordLink table="Person" rowId={from.id} name={from.name} canOpen={from.can_open === true} onNavigate={visit} />
        // It sizes to its words, as in a conversation.
        : <PersonLabel rowId={from.id} name={from.name} label={from.label} canOpen={from.can_open === true} onNavigate={visit} layout="inline" className="[container-type:normal]" />}
    </>
  )
}

/** When it came: the time of day in the list, which is by day; on the card, the day once it is not today. */
function When({ at, withDay = false, className }: { at: string; withDay?: boolean; className?: string }) {
  const when = new Date(at), day = fmtTimelineDay(when)
  return (
    <time dateTime={at} title={fmtInstant(when)} className={cx('tabular-nums', className)}>
      {!withDay || day === 'Today' ? fmtTimeOfDay(when) : day === 'Yesterday' ? day : fmtShortDay(when)}
    </time>
  )
}
