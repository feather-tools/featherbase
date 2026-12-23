// #1757 (ADR 0034): what an app made inside Featherbase adds to the Admin's shell: its own sidebar, the rows its
// builder adds things with, and the app's first screen. Everything else in the app is the Admin's own screen.
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { MADE_APP_NAME, blankPage, madeAppHref, nameFromTitle, pageHref, tableHref, type MadeApp, type MadeAppItem, type MadeAppLink } from 'shared'
import { ArrowDown, ArrowUp, Braces, Button, EmptyState, Field, FileText, List, PageHeader, Pencil, Plus, Table, TextInput, Upload, X, cx, iconButtonClasses, raisedClasses, useToast } from '@featherbase/ui-kit'
import { api } from '../lib/api'
import { pageLoad } from '../lib/page-load'
import { enterMadeApp, saveSidebar, useMadeApp } from '../lib/made-app'
import { SidebarSections, type ShownSection } from './SidebarSections'

type Asking = 'page' | 'existing' | 'arrange' | null

/** Where an item opens: the Admin's own route for it, which the router shows at the app's address. */
const addressOf = (item: MadeAppItem) => (item.kind === 'Page' ? pageHref(item.name) : tableHref(item.name))
const said = (error: unknown) => {
  const { message, fields } = error as { message?: string; fields?: Record<string, string> }
  return fields && Object.keys(fields).length ? Object.values(fields).join('. ') : message ?? String(error)
}

function Dialog({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const titleId = useId()
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])
  // Drawn on the page itself: opened from the sidebar, it would otherwise be held inside the sidebar's column.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-scrim/40" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={raisedClasses(cx('w-full p-5', wide ? 'max-w-xl' : 'max-w-md'))} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId} className="mb-3 text-base font-semibold text-ink">{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  )
}

/** The app's rows in the sidebar, and for its builder the rows that add to it. */
export function MadeAppSidebar({ app }: { app: MadeApp }) {
  const navigate = useNavigate()
  const [asking, setAsking] = useState<Asking>(null)
  const pathname = useRouterState({ select: (state) => state.location.pathname })
  const items: ShownSection = {
    id: 'made-app', title: app.title, tone: 'blue', first: true, testid: 'made-app-items',
    items: app.sidebar.map((item) => ({
      label: item.label, address: addressOf(item), icon: item.kind === 'Page' ? FileText : Table,
      current: pathname === addressOf(item) || pathname.startsWith(`${addressOf(item)}/`),
      ...(item.draft && { badge: <span className="shrink-0 text-xs text-ink-subtle">Draft</span> }),
    })),
  }
  const build: ShownSection = {
    id: 'made-app-build', title: 'Build', tone: 'slate', testid: 'made-app-build',
    items: [
      { label: 'New Page', address: '#new-page', icon: Plus, onPress: () => setAsking('page') },
      { label: 'New Table', address: '/featherbase/admin/new-table', icon: Table },
      { label: 'Import From Excel Or CSV', address: '/featherbase/admin/import', icon: Upload },
      { label: 'Existing Page Or Table', address: '#existing', icon: List, onPress: () => setAsking('existing') },
      { label: 'Arrange Sidebar', address: '#arrange', icon: Pencil, onPress: () => setAsking('arrange') },
      { label: 'Save As Code', address: '/featherbase/admin/save-as-code', icon: Braces },
    ],
  }
  return (
    <>
      <nav className="shrink-0" aria-label={app.title} data-testid="made-app-nav">
        <SidebarSections links="router" sections={[items]} />
        {app.sidebar.length === 0 && <p className="px-4 pt-2 text-xs text-ink-subtle" data-testid="made-app-empty">{app.builds ? 'Nothing here yet. Add a page or a Table below.' : 'Nothing has been opened to you here yet.'}</p>}
      </nav>
      {app.builds && <SidebarSections links="router" sections={[build]} />}
      {asking === 'page' && <NewPage app={app} onClose={() => setAsking(null)} onMade={(name) => { setAsking(null); void navigate({ to: '/featherbase/admin/page/$name', params: { name } }) }} />}
      {asking === 'existing' && <Existing app={app} onClose={() => setAsking(null)} />}
      {asking === 'arrange' && <Arrange app={app} onClose={() => setAsking(null)} />}
    </>
  )
}

function NewPage({ app, onClose, onMade }: { app: MadeApp; onClose: () => void; onMade: (name: string) => void }) {
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = nameFromTitle(title, '-')
  const make = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.post('/api/table/Page', { row_id: name, title: title.trim(), module: app.title, draft_source: blankPage(title.trim()) })
      await saveSidebar(client, app.name, (items) => [...items, { kind: 'Page', name }])
      void client.invalidateQueries({ queryKey: ['home-pages'] })
      onMade(name)
    } catch (refused) {
      setError(said(refused))
      setBusy(false)
    }
  }
  return (
    <Dialog title="New Page" onClose={onClose}>
      <form onSubmit={(event) => void make(event)} className="flex flex-col gap-3">
        <Field label="Title" hint={name ? `Its address ends in /page/${name}` : 'It opens as soon as it is made, as a draft only builders see.'} error={error ?? undefined}>
          <TextInput autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Reorder Plan" />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!name || busy}>{busy ? 'Making…' : 'Make Page'}</Button>
        </div>
      </form>
    </Dialog>
  )
}

function Existing({ app, onClose }: { app: MadeApp; onClose: () => void }) {
  const client = useQueryClient()
  const toast = useToast()
  const addable = useQuery({
    queryKey: ['made-app', app.name, 'addable', app.updated_at],
    queryFn: () => api.get<{ pages: { name: string; title: string }[]; tables: { name: string; label: string }[] }>(`/api/made_apps/${app.name}/addable`),
  })
  const [search, setSearch] = useState('')
  const has = (label: string) => label.toLowerCase().includes(search.trim().toLowerCase())
  const add = async (item: MadeAppItem, label: string) => {
    try {
      await saveSidebar(client, app.name, (items) => [...items, item])
      toast({ tone: 'positive', message: `${label} is in the sidebar` })
    } catch (refused) {
      toast({ tone: 'negative', message: said(refused) })
    }
  }
  const group = (heading: string, rows: { item: MadeAppItem; label: string }[]) => rows.length > 0 && (
    <section aria-label={heading}>
      <h3 className="mb-1 text-xs text-ink-muted">{heading}</h3>
      <ul className="flex flex-col gap-1">
        {rows.map(({ item, label }) => (
          <li key={item.kind + item.name} className="flex items-center gap-2 rounded-control bg-subtle px-3 py-1.5 text-sm text-ink">
            <span className="min-w-0 flex-1 truncate">{label}</span>
            <Button onClick={() => void add(item, label)} aria-label={`Add ${label}`}>Add</Button>
          </li>
        ))}
      </ul>
    </section>
  )
  const pages = (addable.data?.pages ?? []).filter((page) => has(page.title)).map((page) => ({ item: { kind: 'Page' as const, name: page.name }, label: page.title }))
  const tables = (addable.data?.tables ?? []).filter((table) => has(table.label)).map((table) => ({ item: { kind: 'Table' as const, name: table.name }, label: table.label }))
  return (
    <Dialog title="Existing Page Or Table" onClose={onClose} wide>
      <div className="flex flex-col gap-3">
        <TextInput autoFocus type="search" aria-label="Search pages and Tables" placeholder="Search" value={search} onChange={(event) => setSearch(event.target.value)} />
        <div className="flex max-h-[50vh] flex-col gap-3 overflow-auto">
          {group('Pages', pages)}
          {group('Tables', tables)}
          {addable.data && pages.length + tables.length === 0 && <p className="text-sm text-ink-muted">{search ? 'Nothing matches.' : 'Every page and Table is in the sidebar already.'}</p>}
          {addable.error && <p role="alert" className="text-sm text-negative">{said(addable.error)}</p>}
        </div>
        <div className="flex justify-end"><Button variant="primary" onClick={onClose}>Done</Button></div>
      </div>
    </Dialog>
  )
}

function Arrange({ app, onClose }: { app: MadeApp; onClose: () => void }) {
  const client = useQueryClient()
  const [title, setTitle] = useState(app.title)
  const [everyone, setEveryone] = useState(app.open_to === 'Everyone')
  // What each item is called when the builder gives it no label of its own.
  const own = new Map(app.sidebar.map((link: MadeAppLink) => [link.kind + link.name, link.label]))
  const [items, setItems] = useState<MadeAppItem[]>(app.items ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const move = (from: number, by: number) => setItems((was) => {
    const to = from + by
    if (to < 0 || to >= was.length) return was
    const next = [...was]
    ;[next[from], next[to]] = [next[to]!, next[from]!]
    return next
  })
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.patch(`/api/table/App/${app.name}`, { title: title.trim(), open_to: everyone ? 'Everyone' : 'Builders', sidebar: items, updated_at: app.updated_at })
      await client.invalidateQueries({ queryKey: ['made-app', app.name] })
      void client.invalidateQueries({ queryKey: ['app-catalog'] })
      onClose()
    } catch (refused) {
      setError(said(refused))
      setBusy(false)
    }
  }
  return (
    <Dialog title="Arrange Sidebar" onClose={onClose} wide>
      <div className="flex flex-col gap-4">
        <Field label="App Title"><TextInput value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
        <div>
          <p className="mb-1 text-sm font-medium text-ink">Sidebar</p>
          {items.length === 0 && <p className="text-sm text-ink-muted">Nothing is in the sidebar yet.</p>}
          <ul className="flex flex-col gap-1">
            {items.map((item, i) => {
              const was = own.get(item.kind + item.name) ?? item.name
              return (
                <li key={item.kind + item.name} className="flex items-center gap-2 rounded-control bg-subtle px-2 py-1.5" data-testid="arrange-item">
                  <span className="w-12 shrink-0 text-xs text-ink-muted">{item.kind}</span>
                  <TextInput aria-label={`Label of ${was}`} className="min-w-0 flex-1" value={item.label ?? was}
                    onChange={(event) => setItems((all) => all.map((each, at) => (at === i ? { ...each, label: event.target.value } : each)))} />
                  <button type="button" className={iconButtonClasses()} aria-label={`Move ${was} up`} disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp aria-hidden size={16} /></button>
                  <button type="button" className={iconButtonClasses()} aria-label={`Move ${was} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown aria-hidden size={16} /></button>
                  <button type="button" className={iconButtonClasses()} aria-label={`Take ${was} off the sidebar`} onClick={() => setItems((all) => all.filter((_each, at) => at !== i))}><X aria-hidden size={16} /></button>
                </li>
              )
            })}
          </ul>
          <p className="mt-1 text-xs text-ink-muted">Taking an item off the sidebar deletes neither the page nor the Table.</p>
        </div>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" className="mt-0.5" checked={everyone} onChange={(event) => setEveryone(event.target.checked)} />
          <span>Open To Everyone<span className="block text-xs text-ink-muted">Until then only people who may build see this app. Their roles still decide what each person may read.</span></span>
        </label>
        {error && <p role="alert" className="whitespace-pre-wrap text-sm text-negative">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={busy || !title.trim()} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        </div>
      </div>
    </Dialog>
  )
}

/** The app's own address, with nothing after it: its first item, or the screen an empty app starts with. */
export function MadeAppHome() {
  const { app } = useMadeApp()
  const navigate = useNavigate()
  const [asking, setAsking] = useState<'page' | 'existing' | null>(null)
  const first = app?.sidebar[0]
  useEffect(() => {
    if (!first) return
    if (first.kind === 'Page') void navigate({ to: '/featherbase/admin/page/$name', params: { name: first.name }, replace: true })
    else void navigate({ to: '/featherbase/admin/table/$table', params: { table: first.name }, search: { filters: undefined }, replace: true })
  }, [first?.kind, first?.name]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!app || first) return null
  if (!app.builds) return <EmptyState title={app.title} body="Nothing has been opened to you here yet." />
  return (
    <div data-testid="made-app-start">
      <PageHeader title={app.title} status="This app is empty. Add what it needs; each thing you add goes in its sidebar." />
      <div className="mt-6 grid max-w-3xl gap-3 sm:grid-cols-2">
        <Start icon={<Plus aria-hidden size={18} />} label="New Page" body="A screen of your own. It opens at once, as a draft." onPress={() => setAsking('page')} />
        <Start icon={<Table aria-hidden size={18} />} label="New Table" body="Featherbase’s own Table builder." onPress={() => void navigate({ to: '/featherbase/admin/new-table' })} />
        <Start icon={<Upload aria-hidden size={18} />} label="Import From Excel Or CSV" body="A Table made from a file, with its rows." onPress={() => void navigate({ to: '/featherbase/admin/import', search: { table: undefined } })} />
        <Start icon={<List aria-hidden size={18} />} label="Existing Page Or Table" body="Something already in Featherbase, put in this sidebar." onPress={() => setAsking('existing')} />
      </div>
      {asking === 'page' && <NewPage app={app} onClose={() => setAsking(null)} onMade={(page) => { setAsking(null); void navigate({ to: '/featherbase/admin/page/$name', params: { name: page } }) }} />}
      {asking === 'existing' && <Existing app={app} onClose={() => setAsking(null)} />}
    </div>
  )
}

function Start({ icon, label, body, onPress }: { icon: ReactNode; label: string; body: string; onPress: () => void }) {
  return (
    <button type="button" onClick={onPress} className="flex items-start gap-3 rounded-card bg-subtle p-4 text-left hover:bg-border/50 focus-visible:outline-2 focus-visible:outline-focus">
      <span className="mt-0.5 text-action">{icon}</span>
      <span><span className="block text-sm font-medium text-ink">{label}</span><span className="block text-[13px] text-ink-muted">{body}</span></span>
    </button>
  )
}

/** Where a new app is made: a title, and it opens. */
export function NewApp() {
  const navigate = useNavigate()
  const client = useQueryClient()
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const name = nameFromTitle(title, '_')
  const make = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await api.post('/api/table/App', { row_id: name, title: title.trim() })
      void client.invalidateQueries({ queryKey: ['app-catalog'] })
      enterMadeApp(name)
      await navigate({ to: '/featherbase/admin' })
    } catch (refused) {
      setError(said(refused))
      setBusy(false)
    }
  }
  return (
    <div data-testid="new-app">
      <PageHeader title="New App" status="An app has its own sidebar. You add pages, Tables and imports to it, and save it as code when it is right." />
      <form onSubmit={(event) => void make(event)} className="mt-6 flex max-w-md flex-col gap-3">
        <Field label="Title" hint={MADE_APP_NAME.test(name) ? `It opens at ${madeAppHref(name)}` : 'What people see where they switch between apps.'} error={error ?? undefined}>
          <TextInput autoFocus value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Shop Planning" />
        </Field>
        <div><Button type="submit" variant="primary" disabled={!MADE_APP_NAME.test(name) || busy}>{busy ? 'Making…' : 'Make App'}</Button></div>
      </form>
    </div>
  )
}

/** An app's address with no app behind it for this person. Saved as code and installed, the app is at its own address
 *  now, and the window goes there; otherwise the page says so, whatever part of the app was asked for. */
export function MadeAppGone({ name }: { name: string }) {
  const catalog = useQuery({ queryKey: ['app-catalog'], queryFn: () => api.get<{ name: string; href: string; made?: boolean }[]>('/api/app_catalog') })
  const installed = catalog.data?.find((app) => app.name === name && !app.made)
  useEffect(() => { if (installed) pageLoad.assign(installed.href) }, [installed])
  if (!catalog.data && !catalog.error) return null
  if (installed) return null
  return (
    <div className="flex min-h-[60vh] items-center justify-center" data-testid="made-app-gone">
      <EmptyState title="This App Isn’t Here" body={`There is no app at ${madeAppHref(name)}, or it has not been opened to you.`}
        action={<a className="text-sm font-medium text-action hover:underline" href="/featherbase/">Back To Featherbase</a>} />
    </div>
  )
}

/** Inside an app, a link to an Admin address opens inside the app, whoever drew the link: a person's record on a row,
 *  a result of a search. A new tab or window stays the browser's. */
export function useLinksStayInApp(inApp: boolean): void {
  const router = useRouter()
  useEffect(() => {
    if (!inApp) return
    const follow = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
      const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!link || link.target || link.hasAttribute('download')) return
      const to = new URL(link.href, window.location.href)
      if (to.origin !== window.location.origin || !/^\/featherbase\/admin(?:\/|$)/.test(to.pathname)) return
      event.preventDefault()
      void router.navigate({ href: `${to.pathname}${to.search}${to.hash}` })
    }
    document.addEventListener('click', follow)
    return () => document.removeEventListener('click', follow)
  }, [inApp, router])
}
