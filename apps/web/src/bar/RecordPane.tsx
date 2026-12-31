import { Component, Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { openRecordIn } from 'shared'
import { Button, DrillPane, LeaveWarning, PANE_RIGHT_MIN_WIDTH, useMediaQuery } from '@featherbase/ui-kit'
import { APP_ACCENT_ATTRIBUTE, APP_THEME_ATTRIBUTE, THEME_CHANGE_EVENT } from '@featherbase/ui-kit/theme'
import { useOpenPanel } from '../components/bell/panel-place'
import platformCss from '../index.css?inline'
import { shadowCss } from './style'
import type { OpenRecords } from './open-record'

// #1744: where a record opened from an app is drawn: beside the app's page, on every app's page, with nothing declared
// by the app. The bar draws it into an element of its own at the window's edge (design D: the pane lives in the bar),
// and the app's page only gives up the room: its own tree is never touched. Its place follows SplitWithPane's: on the
// right of a wide window, docked at the foot of a narrower one. On the whole page, the app's page stays where it is,
// unseen, so going back finds it as it was.
//
// What it shows is asked for when a record is first opened, so an app's page that opens none loads none of it.
const OpenRecord = lazy(() => import('../components/OpenRecord'))

/** A record that can't be drawn (an app's page left open while the platform was updated) says so in its own pane: the
 *  bar around it, with search and signing out, stays. */
class Undrawn extends Component<{ instead: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? this.props.instead : this.props.children }
}

const ELEMENT = 'featherbase-record'
const PLACE = 'data-featherbase-record'
const WIDTH = '--featherbase-record-width'
const LEFT = '--featherbase-record-left'
const GAP = 8

/** The pane's own box and look: below the drawer a phone's sidebar is (40), and below an app's own dialogs. */
const HOST_CSS = `
  :host { position:fixed; z-index:30; top:auto; right:${GAP}px; bottom:${GAP}px; }
  :host([data-place=right]) { top:calc(var(--featherbase-bar-height, 0px) + ${GAP}px); width:var(${WIDTH}); }
  :host([data-place=bottom]) { left:var(${LEFT}); height:50dvh; }
  :host([data-place=full]) { top:calc(var(--featherbase-bar-height, 0px) + ${GAP}px); left:var(${LEFT}); }
  .record-root { height:100%; overflow:hidden; border-radius:12px; background:var(--color-surface); color:var(--color-ink); font:14px/1.45 var(--font-sans);
    box-shadow:0 1px 3px color-mix(in srgb, var(--color-scrim) 10%, transparent), 0 1px 2px -1px color-mix(in srgb, var(--color-scrim) 10%, transparent); }
  .record-root > aside { height:100%; background:transparent; box-shadow:none; }`

/** The room the app's page gives up: the page beside the sidebar where there is one, else the body. */
const PAGE_CSS = `
html[${PLACE}=right] featherbase-sidebar + * { margin-right:calc(var(${WIDTH}) + ${2 * GAP}px) !important; }
html[${PLACE}=right]:not(:has(featherbase-sidebar)) body { padding-right:calc(var(${WIDTH}) + ${2 * GAP}px) !important; }
html[${PLACE}=right]:not(:has(featherbase-sidebar)) featherbase-bar { margin-right:calc(-1 * var(${WIDTH}) - ${2 * GAP}px); }
html[${PLACE}=bottom] featherbase-sidebar + * { margin-bottom:calc(50dvh + ${2 * GAP}px) !important; }
html[${PLACE}=bottom]:not(:has(featherbase-sidebar)) body { padding-bottom:calc(50dvh + ${GAP}px) !important; }
html[${PLACE}=full] featherbase-sidebar + *, html[${PLACE}=full]:not(:has(featherbase-sidebar)) body > :not(featherbase-bar, ${ELEMENT}) { visibility:hidden !important; }
`

function ensurePageCss() {
  if (document.getElementById('featherbase-record-room')) return
  const style = document.createElement('style')
  style.id = 'featherbase-record-room'
  style.textContent = PAGE_CSS
  document.head.append(style)
}

function makeHost(accent: string | undefined) {
  const host = document.createElement(ELEMENT)
  const shadow = host.attachShadow({ mode: 'open' })
  const style = document.createElement('style')
  style.textContent = `${shadowCss(platformCss)}${HOST_CSS}`
  const root = document.createElement('div')
  root.className = 'record-root'
  root.dataset.testid = 'open-record'
  if (accent) root.setAttribute(APP_ACCENT_ATTRIBUTE, accent)
  shadow.append(style, root)
  return { host, root }
}

const paintedTheme = () => document.documentElement.getAttribute(APP_THEME_ATTRIBUTE) ?? 'light'
const onTheme = (painted: () => void) => {
  window.addEventListener(THEME_CHANGE_EVENT, painted)
  return () => window.removeEventListener(THEME_CHANGE_EVENT, painted)
}

export function RecordPane({ records, app, accent }: { records: OpenRecords; app: string; accent?: string }) {
  const { shown, asking } = useSyncExternalStore(records.subscribe, records.get)
  const theme = useSyncExternalStore(onTheme, paintedTheme)
  // #1669: with the bell's list open, the page has that much less to give up.
  const wide = PANE_RIGHT_MIN_WIDTH + (useOpenPanel() ? 400 : 0)
  const side = useMediaQuery(`(min-width: ${wide}px)`) ? 'right' : 'bottom'
  const [{ host, root }] = useState(() => makeHost(accent))
  const place = shown && (shown.full ? 'full' : side)
  // What was clicked to open the first record; it gets focus back when the pane closes.
  const opener = useRef<{ link: HTMLAnchorElement; then: Element | null } | null>(null)

  // A plain click on a link to this page with a record open in it opens the record here; the browser keeps every other.
  useEffect(() => {
    const clicked = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const path = event.composedPath()
      const link = path.find((el): el is HTMLAnchorElement => el instanceof HTMLAnchorElement && Boolean(el.href))
      if (!link || (link.target && link.target !== '_self') || link.hasAttribute('download')) return
      const inside = path.includes(host)
      // A link to the page itself ("#view=…") that is already in the address moves nothing, so the browser says nothing:
      // the person chose the page, and the record over it closes as it does for any other page.
      if (!inside && records.get().shown && link.getAttribute('href')!.startsWith('#') && link.href === window.location.href) {
        event.preventDefault()
        return records.close()
      }
      // A dialog covers the page, and what is beside it: there the record opens in a new tab, in the app all the same.
      if (!inside && path.some((el) => el instanceof HTMLDialogElement && el.open) && openRecordIn(new URL(link.href).search)) {
        event.preventDefault()
        window.open(link.href, '_blank', 'noopener')
        return
      }
      // A link in something that closes when it is chosen (a word's help) has handed the focus on by now.
      if (!inside && !records.get().shown) opener.current = { link, then: document.activeElement }
      if (records.follow(link.href, inside)) event.preventDefault()
    }
    document.addEventListener('click', clicked)
    return () => document.removeEventListener('click', clicked)
  }, [records, host])

  // A button that goes away when pressed (Full Page, Edit) leaves the focus nowhere; the pane takes it, so the keyboard
  // stays in the record and Escape still closes it.
  useEffect(() => {
    const pressed = () => setTimeout(() => {
      if (host.isConnected && !host.shadowRoot!.activeElement && document.activeElement === document.body)
        root.querySelector('aside')?.focus({ preventScroll: true })
    })
    root.addEventListener('click', pressed)
    return () => root.removeEventListener('click', pressed)
  }, [host, root])

  useLayoutEffect(() => {
    root.dataset.theme = theme
  }, [root, theme])

  useLayoutEffect(() => {
    if (!place) return
    ensurePageCss()
    host.dataset.place = place
    document.documentElement.setAttribute(PLACE, place)
    if (!host.isConnected) document.body.append(host)
  }, [host, place])

  // The pane's width is a part of the app's page, which the sidebar leaves more or less of.
  const open = place !== null
  useLayoutEffect(() => {
    if (!open) return
    const page = document.documentElement
    const sidebar = document.querySelector('featherbase-sidebar')
    const measure = () => {
      const left = Math.max(GAP, Math.round(sidebar?.getBoundingClientRect().right ?? 0))
      page.style.setProperty(LEFT, `${left}px`)
      page.style.setProperty(WIDTH, `${Math.max(360, Math.round((window.innerWidth - left) * 0.4))}px`)
    }
    measure()
    window.addEventListener('resize', measure)
    const observer = sidebar && typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : undefined
    observer?.observe(sidebar!)
    return () => {
      window.removeEventListener('resize', measure)
      observer?.disconnect()
      const hadFocus = document.activeElement === document.body || document.activeElement === host
      page.removeAttribute(PLACE)
      host.remove()
      if (!hadFocus) return
      // The page may have drawn its link anew meanwhile.
      const { link, then } = opener.current ?? {}
      const again = link && !link.isConnected ? [...document.querySelectorAll<HTMLAnchorElement>('a[data-record-link]')]
        .find((one) => one.dataset.table === link.dataset.table && one.dataset.row === link.dataset.row) ?? then as HTMLElement | null : link
      again?.focus({ preventScroll: true })
      opener.current = null
    }
  }, [open, host])

  if (!shown) return null
  return createPortal(<>
    <Undrawn key={JSON.stringify([shown.table, shown.row])} instead={
      <DrillPane kind="" title="Not Loaded" place={side} onClose={records.close}>
        <p className="text-sm text-ink-muted">This record didn't open. The page may be older than the platform; loading it again opens the record.</p>
        <Button className="self-start" onClick={() => window.location.reload()}>Load Again</Button>
      </DrillPane>}>
    <Suspense fallback={null}>
      <OpenRecord shown={shown} app={app} place={side}
        onBack={records.back} onClose={records.close} onFill={records.fill} onChanges={records.holdsChanges} />
    </Suspense>
    </Undrawn>
    <LeaveWarning open={asking} onStay={records.stay} onLeave={records.leave} />
  </>, root)
}
