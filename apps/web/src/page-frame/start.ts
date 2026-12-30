import { conditionFilters, pageHref, rowHref, type ListFilter, type PageFacts } from 'shared'
import { dataColumns, metaPath, pageCalls, platformChanged, signPageCallsAs, thisPageIsTheAdmin, type ListTableMeta } from '@featherbase/ui-kit'
import { definePageTags, drawAgain, givePageParts } from './elements'
import type { FromFrame, FromShell, PageOpening } from './protocol'

// #1410 (ADR 0032): draws one page. `fb` is what makes a page's script short, not a limit on it: a page runs as the
// person looking, so it may also call the server itself, or load a library.

type Row = Record<string, unknown>
const at = (table: string, row?: string) => `/api/table/${encodeURIComponent(table)}${row === undefined ? '' : `/${encodeURIComponent(row)}`}`

/** What an app returned, out of the server's answer around it. */
const returned = async (asked: Promise<{ result: unknown }>) => (await asked).result

/** `fb`, as a page's script finds it. */
function scriptApi(say: (message: FromFrame) => void, facts: PageFacts, toast: (message: string, tone?: 'positive' | 'negative') => void) {
  const changed = (table: string) => platformChanged(pageCalls, `list:${table}`)
  const tables = new Map<string, Promise<ListTableMeta>>()
  const tableOf = (table: string) => {
    if (!tables.has(table)) tables.set(table, pageCalls.get<ListTableMeta>(metaPath(table)))
    return tables.get(table)!
  }
  return Object.freeze({
    me: facts.me,
    today: facts.today,
    /** Rows of a Table: `where` as a tag writes it, or the list API's filters. At most `limit` of them, which is at most
     *  500: `total` on the answer says how many there are. */
    list: async (table: string, { where, columns, sort, limit = 500 }: { where?: string | ListFilter[]; columns?: string[]; sort?: string; limit?: number } = {}): Promise<Row[] & { total: number }> => {
      const query = new URLSearchParams({ limit_page_length: String(limit) })
      const filters = typeof where === 'string' ? conditionFilters(where, facts) : where
      if (filters?.length) query.set('filters', JSON.stringify(filters))
      const wanted = columns ?? dataColumns(await tableOf(table)).map((column) => column.column_name)
      query.set('fields', JSON.stringify([...new Set(['row_id', 'updated_at', ...wanted])]))
      if (sort) query.set('order_by', /\s(asc|desc)$/.test(sort) ? sort : `${sort} asc`)
      const { data, total } = await pageCalls.get<{ data: Row[]; total: number }>(`${at(table)}?${query}`)
      return Object.assign(data, { total })
    },
    get: (table: string, row: string) => pageCalls.get<Row>(at(table, row)),
    create: async (table: string, values: Row) => { const made = await pageCalls.post<Row>(at(table), values); void changed(table); return made },
    /** Saves `values` to a row: the row as it was read, so a change made meanwhile is never overwritten. */
    save: async (table: string, row: Row, values: Row) => {
      const saved = await pageCalls.patch<Row>(at(table, String(row.row_id)), { ...values, updated_at: row.updated_at })
      void changed(table)
      return saved
    },
    /** One of an installed app's own actions, or reads: "tickets/close". What the app returned comes back, as the
     *  SDK's `act` and `read` give it to an app's own page. */
    run: (action: string, payload: Row = {}) => returned(pageCalls.post(`/api/app_actions/${action}`, { idempotencyKey: crypto.randomUUID(), payload })),
    read: (read: string, payload: Row = {}) => returned(pageCalls.post(`/api/app_reads/${read}`, { payload })),
    /** Any address of the server's: fb.api.get('/api/…'), and post, patch, put, delete. */
    api: pageCalls,
    open: (table: string, row: string) => say({ say: 'open', href: rowHref(table, row), newTab: false }),
    openPage: (name: string) => say({ say: 'open', href: pageHref(name), newTab: false }),
    toast,
    /** Hears when a Table's rows change, here or anywhere. Returns the way to stop. */
    onChange: (table: string, heard: () => void) => pageCalls.listen!([`list:${table}`], (event) => {
      // Once a dropped connection is back too: a change made meanwhile was missed.
      if (event.channel === `list:${table}` || event.event === 'reconnected') heard()
    }),
    /** A choice the page keeps in its address, so a reload or a shared link opens it the same. */
    param: (name: string) => new URLSearchParams(location.search).get(name),
    setParam: (name: string, value: string | null) => {
      const next = new URLSearchParams(location.search)
      if (value === null || value === '') next.delete(name); else next.set(name, value)
      history.replaceState(history.state, '', `${location.pathname}${next.size ? `?${next}` : ''}`)
    },
  })
}

/** The address of the frame is the page's own: what its lists and script write there goes to the shell's address. */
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

/** How long the page waits for one script before the rest of it goes on. */
const SCRIPT_WAIT = 10_000

/** Runs the page's scripts in order, as a page loaded the ordinary way would; resolves when all have run. */
async function runScripts(root: HTMLElement, own: Window, problem: (message: string) => void): Promise<void> {
  for (const written of root.querySelectorAll('script')) {
    if (written.type && !/^(module|text\/javascript|application\/javascript)$/.test(written.type)) continue
    const script = document.createElement('script')
    for (const { name, value } of written.attributes) script.setAttribute(name, value)
    script.textContent = written.textContent
    // A plain script written in the page has run by the time it is in it.
    if (written.type !== 'module' && !written.src) { written.replaceWith(script); continue }
    await new Promise<void>((done) => {
      const RAN = 'featherbase-script-ran'
      const over = () => { clearTimeout(waiting); own.removeEventListener('error', over); own.removeEventListener(RAN, over); done() }
      const waiting = setTimeout(() => { problem('A script on this page has not finished after 10 seconds. The scripts after it were started without it.'); over() }, SCRIPT_WAIT)
      // A file says when it has run. Browsers differ on a module written in the page, so it says so itself, on its
      // last line; one that fails never gets there, and the window hears of that.
      script.onload = script.onerror = over
      if (!written.src) {
        script.textContent += `\n;dispatchEvent(new Event('${RAN}'))`
        own.addEventListener(RAN, over)
        own.addEventListener('error', over)
      }
      written.replaceWith(script)
    })
  }
}

/** Draws the page the shell sends over `port`, in `root`. Returns the way to stop. */
export function startPage(port: MessagePort, root: HTMLElement): () => void {
  // As the Admin around it signs in.
  signPageCallsAs({ storedSignIn: true })
  // A page is part of the Admin, but the frame is a document of its own, so it says so again (#1933). Without it a record
  // link is built on the frame's own address, where nothing is drawn.
  thisPageIsTheAdmin()
  const stop: (() => void)[] = []
  const say = (message: FromFrame) => port.postMessage(message)
  /** The window the page's scripts run in. */
  const own = root.ownerDocument.defaultView!
  const toast = (message: string, tone: 'positive' | 'negative' = 'positive') => say({ say: 'toast', message, tone })
  const problem = (message: string) => say({ say: 'problem', message })

  const paint = (theme: 'light' | 'dark') => { if (document.documentElement.dataset.theme !== theme) document.documentElement.dataset.theme = theme }
  const unsaved = new Set<Element>()
  let header: HTMLElement[] = []
  const readHeader = () => {
    const found = [...root.querySelectorAll<HTMLElement>('[data-header]')]
    header = found
    say({ say: 'header', actions: found.map((button) => ({ label: button.textContent?.trim() ?? '', primary: button.hasAttribute('data-primary'), disabled: (button as HTMLButtonElement).disabled === true })) })
  }

  const open = async (page: PageOpening) => {
    if (location.search !== page.search) history.replaceState(history.state, '', `${location.pathname}${page.search}`)
    stop.push(mirrorAddress((search) => say({ say: 'search', search })))
    let scriptsRun = false
    givePageParts({
      facts: page.facts, toast, problem, scriptsRun: () => scriptsRun,
      unsaved: (from, is) => {
        const before = unsaved.size > 0
        if (is) unsaved.add(from); else unsaved.delete(from)
        if (before !== unsaved.size > 0) say({ say: 'unsaved', unsaved: unsaved.size > 0 })
      },
    })
    ;(own as unknown as { fb: unknown }).fb = scriptApi(say, page.facts, toast)
    definePageTags()

    // The page's words and tags first, then its scripts, which then find both.
    const written = new DOMParser().parseFromString(page.html, 'text/html')
    root.replaceChildren(...[...written.head.childNodes, ...written.body.childNodes].map((node) => document.adoptNode(node)))
    if (written.body.className) root.className = written.body.className
    readHeader()
    let headerWas = root.querySelectorAll('[data-header]').length
    const seen = new MutationObserver((changes) => {
      const now = root.querySelectorAll('[data-header]').length
      if (now !== headerWas || changes.some(({ target }) => (target instanceof Element ? target : target.parentElement)?.closest('[data-header]'))) { headerWas = now; readHeader() }
    })
    seen.observe(root, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['disabled', 'data-header', 'data-primary'] })
    stop.push(() => seen.disconnect())
    await runScripts(root, own, problem)
    scriptsRun = true
    drawAgain()
  }

  const failed = (event: ErrorEvent | PromiseRejectionEvent) => {
    const error = 'reason' in event ? event.reason : event.error ?? event.message
    // A browser notice about layout, never a mistake of the page's.
    if (String(error).includes('ResizeObserver loop')) return
    const { name, message } = (error ?? {}) as Partial<Error>
    problem(typeof message !== 'string' ? String(error) : name && name !== 'Error' ? `${name}: ${message}` : message)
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
    if (data.say === 'page') { paint(data.page.theme); void open(data.page) }
    else if (data.say === 'theme') paint(data.theme)
    else if (data.say === 'press') header[data.action]?.click()
  }
  return () => { stop.forEach((each) => each()); port.close() }
}
