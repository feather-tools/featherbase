import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useRouter } from '@tanstack/react-router'
import { NOTICES_AT_ONCE } from 'shared'
import { Bell as BellIcon, ChevronLeft, X, buttonClasses, cx, fmtCount, iconButtonClasses, panelClasses, raisedClasses, useMediaQuery, useTopLayer, useTopLayerCover } from '@featherbase/ui-kit'
import { useBarAddress } from '../../lib/bar-address'
import { useCurrentPageTitle } from '../../lib/page-title'
import { SIDEBAR_DRAWER_QUERY, setSidebarDrawerOpen, useSidebar, useSidebarSlots } from '../../lib/sidebar-collapsed'
import { useGoTo } from '../go-to'
import { NoticeHead, NoticeList } from './NoticeList'
import { useNotices, type Bell as BellState } from './notices'
import { PANEL_FLOATS_QUERY, PANEL_WIDTH, closePanel, keepInPanel, openPanel, useOpenPanel, type OpenPanel } from './panel-place'

/** Resting on the bell for this long opens the card, and it stays this long after the pointer has left both. */
const OPENS_AFTER = 200, CLOSES_AFTER = 350

/**
 * The bell (#1669), for everyone signed in, on every page: how many of their notices are unread. Resting on it shows the
 * newest five on a card; pressing it, or anything on the card, opens the whole list beside the page, which stays while
 * other pages open. `place`: at the top of the sidebar, on its rail, or on the bar of a page without a sidebar.
 */
export function Bell({ place }: { place: 'sidebar' | 'rail' | 'bar' }) {
  const panel = useOpenPanel()
  const [peeking, setPeeking] = useState(false)
  const bell = useNotices(panel ? panel.limit ?? NOTICES_AT_ONCE : peeking ? NOTICES_AT_ONCE : null)
  const button = useRef<HTMLButtonElement>(null)
  const go = useGoTo()
  const title = useCurrentPageTitle()
  const onAppPage = useBarAddress() !== null
  const router = useRouter()
  /** This page's address: over an app's page the bar's own router names no page. */
  const here = () => (onAppPage ? window.location.pathname + window.location.search + window.location.hash : router.state.location.href)
  const slot = useSidebarSlots()?.panel
  const floats = useMediaQuery(PANEL_FLOATS_QUERY) || place === 'bar'
  const { drawerOpen } = useSidebar()
  const drawerShut = useMediaQuery(SIDEBAR_DRAWER_QUERY) && place !== 'bar' && !drawerOpen

  // ---- the card ----
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const peek = (open: boolean, after = 0) => {
    clearTimeout(timer.current)
    if (after) timer.current = setTimeout(() => setPeeking(open), after)
    else setPeeking(open)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const showsCard = peeking && !panel
  useEffect(() => {
    if (!showsCard) return
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') setPeeking(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [showsCard])

  // ---- the list ----
  const open = () => {
    peek(false)
    bell.forget()
    // An app that names no row of its sidebar says what its page is in its own title; an Admin page, in its heading, which
    // is also a record's own name.
    openPanel({ href: here(), name: onAppPage ? title ?? (document.title || undefined) : document.querySelector('main h1')?.textContent?.trim() || title })
  }
  const close = () => { bell.forget(); closePanel(); button.current?.focus() }
  const visit = (href: string) => {
    setSidebarDrawerOpen(false)
    // Over the page, the list would hide what was opened.
    if (floats) { peek(false); closePanel() } else if (!panel) open()
    go(href)
  }

  const unread = bell.unread
  const list = panel && !drawerShut && (
    <Panel key={floats ? 'over' : 'beside'} panel={panel} bell={bell} floats={floats && place} visit={visit} onClose={close}
      onBack={() => {
        close()
        if (panel.from.href !== here()) { setSidebarDrawerOpen(false); go(panel.from.href) }
      }} />
  )
  return (
    <div className="relative shrink-0"
      // Only a pointer that hovers: touch and the keyboard go straight to the list.
      onPointerEnter={(e) => { if (e.pointerType !== 'touch' && !panel) peek(true, OPENS_AFTER) }}
      onPointerLeave={(e) => { if (e.pointerType !== 'touch') peek(false, CLOSES_AFTER) }}>
      <button ref={button} type="button" data-testid="notif-bell" aria-expanded={Boolean(list)} onClick={() => (list ? close() : open())}
        onKeyDown={(e) => { if (e.key === 'Escape' && list) { e.stopPropagation(); close() } }}
        className={iconButtonClasses(cx('hover:bg-fill-hover aria-expanded:bg-action-tint aria-expanded:text-action', place === 'rail' ? 'size-10' : 'size-8'))}>
        <BellIcon aria-hidden size={place === 'rail' ? 18 : 16} />
        <span className="sr-only">Notifications{unread > 0 && `, ${fmtCount(unread)} unread`}</span>
        {unread > 0 && (
          <span aria-hidden data-testid="unread-count" className="absolute -top-1 -right-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-action px-1 text-xs leading-none font-bold text-action-ink">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {showsCard && (
        <Card place={place}>
          <NoticeHead bell={bell} brief />
          <NoticeList bell={bell} brief visit={visit} />
          <div className="mt-1 flex justify-center border-t border-ink/10 pt-1">
            <button type="button" onClick={open} className={buttonClasses({ variant: 'quiet' })}>Show All</button>
          </div>
        </Card>
      )}
      {list && (slot ? createPortal(list, slot) : list)}
    </div>
  )
}

/** Beside the sidebar, below the bell; over everything on the page, so nothing cuts it off. */
function Card({ place, children }: { place: 'sidebar' | 'rail' | 'bar'; children: ReactNode }) {
  const card = useRef<HTMLElement>(null)
  const edge = useRef<HTMLSpanElement>(null)
  useTopLayer(true, card, edge, place === 'bar' ? 'below-end' : 'below-start')
  return (
    <>
      <span ref={edge} aria-hidden className={cx('pointer-events-none absolute inset-y-0', place === 'bar' ? 'right-0' : place === 'rail' ? 'left-full ml-4' : 'left-full ml-3')} />
      <section ref={card} aria-label="Newest Notifications" data-beside-rail
        className={raisedClasses(cx('absolute top-full z-50 mt-1 w-[380px] max-w-[calc(100vw-1rem)] overflow-y-auto px-2 pt-1 pb-1 text-left font-normal text-ink', place === 'bar' ? 'right-0' : 'left-full'))}>
        {children}
      </section>
    </>
  )
}

/** Where the list stands when it lies over the page. */
const OVER = {
  sidebar: 'right-auto left-[248px]', rail: 'right-auto left-16', bar: 'left-auto right-2',
}

function Panel({ panel, bell, floats, visit, onBack, onClose }: {
  panel: OpenPanel; bell: BellState; floats: false | keyof typeof OVER; visit: (href: string) => void; onBack: () => void; onClose: () => void
}) {
  const box = useRef<HTMLElement>(null)
  const body = useRef<HTMLDivElement>(null)
  const beside = useRef<HTMLElement>(null)
  useTopLayerCover(floats ? box : beside)

  // Opened on this page, the focus goes into it, so that Escape and the keyboard are there; brought by a page load, the
  // focus is the page's.
  const opened = useRef(panel.top === undefined)
  useLayoutEffect(() => { if (opened.current) box.current?.focus({ preventScroll: true }) }, [])

  // The next page draws it where this one left it.
  const ready = Boolean(bell.list)
  useLayoutEffect(() => { if (ready && panel.top && body.current) body.current.scrollTop = panel.top }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps -- once, when there is something to scroll
  useLayoutEffect(() => {
    const el = body.current!
    const leaving = () => keepInPanel({ top: el.scrollTop })
    window.addEventListener('pagehide', leaving)
    // The page may also draw another frame round itself.
    return () => { window.removeEventListener('pagehide', leaving); leaving() }
  }, [])

  const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
  return (
    <section ref={box} tabIndex={-1} aria-label="Notifications" data-testid="bell-panel" data-beside-rail onKeyDown={onKeyDown}
      style={floats ? undefined : { width: PANEL_WIDTH }}
      className={cx(floats
        ? raisedClasses(cx('fixed inset-y-2 m-0 h-auto max-h-none w-[24rem] max-w-[calc(100vw-1rem)] max-md:inset-x-2 max-md:w-auto', OVER[floats]))
        : panelClasses('sidebar-panel my-2 mr-2 shrink-0'), 'flex flex-col text-ink outline-none')}>
      <NoticeHead bell={bell} end={<button type="button" aria-label="Close Notifications" title="Close" onClick={onClose} className={iconButtonClasses('size-8')}><X aria-hidden size={16} /></button>}>
        <div className="px-3 pb-1">
          <button type="button" onClick={onBack} className={buttonClasses({ variant: 'quiet', className: 'min-h-7 max-w-full gap-1 px-2 text-[13px] font-normal' })}>
            <ChevronLeft aria-hidden size={14} className="shrink-0" /><span className="truncate">Back{panel.from.name && ` To ${panel.from.name}`}</span>
          </button>
        </div>
      </NoticeHead>
      {/* `relative`: a row's words for a screen reader stand where the row does, or they would lengthen the page itself. */}
      <div ref={body} className="relative min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        <NoticeList bell={bell} visit={visit} noneLeft={() => box.current?.focus()} />
        {bell.list?.earlier && (
          <div className="flex justify-center pt-2">
            <button type="button" onClick={() => keepInPanel({ limit: (panel.limit ?? NOTICES_AT_ONCE) + NOTICES_AT_ONCE })} className={buttonClasses({ variant: 'quiet' })}>Show Earlier</button>
          </div>
        )}
      </div>
    </section>
  )
}
