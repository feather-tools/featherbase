import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import * as ReactDOM from 'react-dom'
import * as ReactDOMClient from 'react-dom/client'
import * as kit from '@featherbase/ui-kit'
import * as sdk from '@featherbase/sdk'
import type { FromFrame, FromShell, PageOpening } from './protocol'

// Draws one page (ADR 0034): a React component the server compiled when it was saved. Its imports are answered with
// the frame's own copies of React, the UI kit and the SDK, so a page and the platform share one of each. A page is
// trusted, as an app is: it runs as the person looking.

/** What a page may import (apps/server/src/page-code.ts, PAGE_IMPORTS). */
const MODULES: Record<string, unknown> = {
  react: React, 'react/jsx-runtime': jsxRuntime, 'react-dom': ReactDOM, 'react-dom/client': ReactDOMClient,
  '@featherbase/ui-kit': kit, '@featherbase/sdk': sdk,
}

/** The component a page's code exports. */
export function pageComponent(code: string): React.ComponentType {
  const module = { exports: {} as { default?: unknown } }
  const require = (name: string) => {
    if (!(name in MODULES)) throw new Error(`A page may not import "${name}"`)
    return MODULES[name]
  }
  new Function('require', 'module', 'exports', code)(require, module, module.exports)
  const Page = module.exports.default
  if (typeof Page !== 'function') throw new Error('The page exports no component: export default function Page() { … }')
  return Page as React.ComponentType
}

/** A mistake while the page draws is said in its place, and to its author. */
class Drawn extends React.Component<{ problem: (message: string) => void; children: React.ReactNode }, { failed: string | null }> {
  state = { failed: null as string | null }
  static getDerivedStateFromError(error: unknown) { return { failed: saidOf(error) } }
  componentDidCatch(error: unknown) { this.props.problem(saidOf(error)) }
  render() {
    if (this.state.failed === null) return this.props.children
    return <kit.Notice tone="negative"><p className="font-medium">This page could not be drawn.</p></kit.Notice>
  }
}

function saidOf(error: unknown): string {
  const { name, message } = (error ?? {}) as Partial<Error>
  return typeof message !== 'string' ? String(error) : name && name !== 'Error' ? `${name}: ${message}` : message
}

/** The address of the frame is the page's own: what its lists and the page write there goes to the shell's address. */
function mirrorAddress(tell: (search: string) => void): () => void {
  const undo: (() => void)[] = []
  let last = location.search
  const moved = () => { if (location.search !== last) { last = location.search; tell(last) } }
  for (const name of ['pushState', 'replaceState'] as const) {
    const was = history[name]
    history[name] = function (this: History, ...args: Parameters<History['pushState']>) { was.apply(history, args); moved() }
    undo.push(() => { history[name] = was })
  }
  window.addEventListener('popstate', moved)
  undo.push(() => window.removeEventListener('popstate', moved))
  return () => undo.forEach((each) => each())
}

/** Draws the page the shell sends over `port`, in `root`. Returns the way to stop. */
export function startPage(port: MessagePort, root: HTMLElement): () => void {
  // As the Admin around it signs in.
  kit.signPageCallsAs({ storedSignIn: true })
  const stop: (() => void)[] = []
  const say = (message: FromFrame) => port.postMessage(message)
  const own = root.ownerDocument.defaultView!
  const problem = (message: string) => say({ say: 'problem', message })
  const paint = (theme: 'light' | 'dark') => { if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme }

  const open = (page: PageOpening) => {
    if (location.search !== page.search) history.replaceState(history.state, '', `${location.pathname}${page.search}`)
    stop.push(mirrorAddress((search) => say({ say: 'search', search })))
    let Page: React.ComponentType
    try { Page = pageComponent(page.code) } catch (error) { problem(saidOf(error)); return }
    const drawn = ReactDOMClient.createRoot(root)
    drawn.render(<Drawn problem={problem}><kit.ToastProvider><Page /></kit.ToastProvider></Drawn>)
    stop.push(() => drawn.unmount())
  }

  const failed = (event: ErrorEvent | PromiseRejectionEvent) => {
    const error = 'reason' in event ? event.reason : event.error ?? event.message
    // A browser notice about layout, never a mistake of the page's.
    if (String(error).includes('ResizeObserver loop')) return
    problem(saidOf(error))
  }
  own.addEventListener('error', failed)
  own.addEventListener('unhandledrejection', failed)
  stop.push(() => { own.removeEventListener('error', failed); own.removeEventListener('unhandledrejection', failed) })

  // A link opens in the shell, not inside the frame.
  const follow = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.('a[href]')
    if (!link || event.defaultPrevented || event.button !== 0) return
    const href = link.getAttribute('href')!
    if (/^(#|mailto:|tel:)/.test(href) || link.hasAttribute('download')) return
    event.preventDefault()
    say({ say: 'open', href, newTab: event.metaKey || event.ctrlKey || event.shiftKey || link.getAttribute('target') === '_blank' })
  }
  root.addEventListener('click', follow)
  stop.push(() => root.removeEventListener('click', follow))

  port.onmessage = ({ data }: MessageEvent<FromShell>) => {
    if (data.say === 'page') { paint(data.page.theme); open(data.page) }
    else if (data.say === 'theme') paint(data.theme)
  }
  return () => { stop.forEach((each) => each()); port.close() }
}
