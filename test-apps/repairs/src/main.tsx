/// <reference types="vite/client" />
// Repairs' page: the list beside the repair that is open. Its address names both (?repair=REP-00001#view=mine), and
// the page follows its address, so the sidebar, Back and a copied link all lead to the same place.
import { createElement, useCallback, useEffect, useState, type FormEvent } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Button, Card, Comments, cx, EmptyState, Field, Notice, PersonPicker, RecordLink, RecordStar, STARS_TOPIC, Select, ShareButton,
  SharedWithYou, StatusPill, TextInput, THEME_CHANGE_EVENT, fmtDate, inputClasses, paintTheme, usePlatformChange, useSidebarRows, type StatusTone,
} from '@featherbase/ui-kit'
import { appClient } from '@featherbase/sdk'
import { version } from '../featherbase.json'
import './style.css'

const app = appClient('repairs', version, { storedSignIn: true })

type Repair = { row_id: string; title: string; reported_by: string; repair_state: string; assigned_to?: string | null; place?: string | null; updated_at: string }
type Event = { row_id: string; happened: string; note?: string | null; person?: string | null; by: string; at: string }
type Names = Record<string, string | null>
type Session = { user: string; name: string; desk: boolean; places: string[] }
type Detail = { repair: Repair; history: Event[]; may_move: boolean; details?: string; names: Names }

const VIEWS = [
  { id: 'all', label: 'All Repairs', icon: 'list', shows: () => true },
  { id: 'mine', label: 'Reported By Me', icon: 'person', shows: (r: Repair, me: string) => r.reported_by === me },
  { id: 'assigned', label: 'Assigned To Me', icon: 'wrench', shows: (r: Repair, me: string) => r.assigned_to === me },
] as const
const TONE: Record<string, StatusTone> = { New: 'caution', Started: 'neutral', Done: 'positive' }

const inAddress = () => ({
  repair: new URLSearchParams(window.location.search).get('repair') ?? '',
  view: VIEWS.find((v) => window.location.hash === `#view=${v.id}`) ?? VIEWS[0],
})
/** One read of the app, answered again whenever `again` changes; its refusal is said on the page. */
const read = async <T,>(name: string, payload: object = {}) => (await app.read<{ answer: T }>(name, payload as Record<string, unknown>)).answer

function Person({ id, names }: { id: string; names: Names }) {
  return <RecordLink table="Person" rowId={id} name={names[id] ?? 'Someone'} canOpen="ask" />
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [list, setList] = useState<{ repairs: Repair[]; names: Names }>({ repairs: [], names: {} })
  const [detail, setDetail] = useState<Detail | null>(null)
  const [at, setAt] = useState(inAddress)
  const [adding, setAdding] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const changed = usePlatformChange()
  const said = (err: unknown) => setProblem((err as Error).message)

  const loadList = useCallback(() => read<typeof list>('list').then(setList).catch(said), [])
  const loadDetail = useCallback((id: string) => read<Detail>('detail', { row_id: id }).then((d) => {
    // Someone may have moved on to another repair while this one was read.
    if (inAddress().repair === id) setDetail(d)
  }).catch(said), [])
  useEffect(() => { read<Session>('session').then(setSession).catch(said); void loadList() }, [loadList])
  useEffect(() => {
    if (at.repair) void loadDetail(at.repair)
    else setDetail(null)
  }, [at.repair, loadDetail])
  useEffect(() => {
    // #1768: Back, Forward and the sidebar move the address with no page load; an address that names no repair keeps
    // the open one, and is given its name.
    const follow = () => setAt((was) => {
      const now = inAddress()
      if (now.repair || !was.repair) return now
      window.history.replaceState(window.history.state, '', `?repair=${encodeURIComponent(was.repair)}${window.location.hash}`)
      return { ...now, repair: was.repair }
    })
    window.addEventListener('popstate', follow)
    window.addEventListener('hashchange', follow)
    return () => { window.removeEventListener('popstate', follow); window.removeEventListener('hashchange', follow) }
  }, [])

  const open = (id: string) => {
    window.history.pushState(null, '', `?repair=${encodeURIComponent(id)}${window.location.hash}`)
    setAt(inAddress())
  }
  async function act(name: string, payload: Record<string, unknown>) {
    setBusy(true)
    setProblem('')
    try {
      const { repair } = await app.act<{ repair: Repair }>(name, payload)
      // A starred repair's title and whether it is finished show in the sidebar's Starred row too.
      void changed(STARS_TOPIC)
      await Promise.all([loadList(), name === 'report' ? open(repair.row_id) : loadDetail(repair.row_id)])
      return true
    } catch (err) { said(err); return false } finally { setBusy(false) }
  }

  const me = session?.user ?? ''
  const shown = list.repairs.filter((repair) => at.view.shows(repair, me))
  useSidebarRows({
    followsAddress: true,
    current: [`#view=${at.view.id}`],
    sections: [{ id: 'views', items: VIEWS.map((view) => ({
      id: view.id, label: view.label, icon: view.icon, address: `#view=${view.id}`, count: list.repairs.filter((r) => view.shows(r, me)).length,
    })) }],
  })

  return (
    <div className="grid h-[calc(100vh-var(--featherbase-bar-height,48px))] grid-cols-[auto_minmax(0,1fr)] bg-canvas text-ink">
      {createElement('featherbase-sidebar', { 'aria-label': 'Repair views' })}
      <main className="flex min-h-0 flex-col gap-4 overflow-auto p-6">
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl font-semibold">{at.view.label}</h1>
          <Button variant="primary" disabled={!session} onClick={() => setAdding(!adding)}>Report A Repair</Button>
        </div>
        {problem && <Notice tone="negative">{problem}</Notice>}
        {adding && session && <Report places={session.places} busy={busy} send={async (values) => { if (await act('report', values)) setAdding(false) }} />}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <ul aria-label="Repairs" className="flex flex-col gap-2">
            {shown.map((repair) => (
              <li key={repair.row_id} data-repair={repair.row_id} className={cx('flex items-center gap-2 rounded-card bg-surface p-3', repair.row_id === at.repair && 'bg-action-tint')}>
                <RecordStar table="repairs.repair" row={repair.row_id} name={repair.title} />
                <button type="button" className="min-w-0 flex-1 cursor-pointer text-left" aria-pressed={repair.row_id === at.repair} onClick={() => open(repair.row_id)}>
                  <span className="block truncate font-medium">{repair.title}</span>
                  <span className="text-sm text-ink-muted">{repair.row_id} · {repair.assigned_to ? list.names[repair.assigned_to] ?? 'Assigned' : 'Unassigned'}</span>
                </button>
                <StatusPill tone={TONE[repair.repair_state]}>{repair.repair_state}</StatusPill>
              </li>
            ))}
            {!shown.length && <EmptyState title="No Repairs Here" body="Report something broken, and it shows here until it is fixed." />}
          </ul>
          {detail && session && <OpenRepair key={detail.repair.row_id} {...detail} desk={session.desk} busy={busy} act={act} refresh={() => void loadDetail(detail.repair.row_id)} />}
        </div>
      </main>
    </div>
  )
}

function Report({ places, busy, send }: { places: string[]; busy: boolean; send: (values: Record<string, unknown>) => void }) {
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    send(Object.fromEntries(new FormData(event.currentTarget)))
  }
  return (
    <Card>
      <form aria-label="Report a repair" className="flex flex-col gap-3 p-4" onSubmit={submit}>
        <Field label="What Is Broken"><TextInput name="title" required /></Field>
        <Field label="What Happened"><textarea name="details" required rows={3} className={inputClasses()} /></Field>
        {places.length > 0 && <Field label="Place"><Select name="place" defaultValue=""><option value="">Not Said</option>{places.map((p) => <option key={p}>{p}</option>)}</Select></Field>}
        <div><Button type="submit" variant="primary" loading={busy}>Send</Button></div>
      </form>
    </Card>
  )
}

function OpenRepair({ repair, history, may_move, details, names, desk, busy, act, refresh }: Detail & {
  desk: boolean; busy: boolean; act: (name: string, payload: Record<string, unknown>) => Promise<boolean>; refresh: () => void
}) {
  const revision = { row_id: repair.row_id, updated_at: repair.updated_at }
  const next = repair.repair_state === 'New' ? { state: 'Started', label: 'Start' } : repair.repair_state === 'Started' ? { state: 'Done', label: 'Finish' } : null
  return (
    <article aria-label="Repair" className="flex flex-col gap-4 rounded-card bg-surface p-5">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-semibold">{repair.title}</h2>
        <RecordStar table="repairs.repair" row={repair.row_id} name={repair.title} size="title" />
        <StatusPill tone={TONE[repair.repair_state]}>{repair.repair_state}</StatusPill>
        {details !== undefined && <ShareButton table="repairs.request" row={repair.row_id} words={{ noun: 'Repair', made: 'reported it' }} onChange={refresh} />}
      </header>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm">
        <dt className="text-ink-subtle">Number</dt><dd>{repair.row_id}</dd>
        <dt className="text-ink-subtle">Reported By</dt><dd><Person id={repair.reported_by} names={names} /></dd>
        <dt className="text-ink-subtle">Assigned To</dt><dd>{repair.assigned_to ? <Person id={repair.assigned_to} names={names} /> : 'Unassigned'}</dd>
        {repair.place && <><dt className="text-ink-subtle">Place</dt><dd>{repair.place}</dd></>}
      </dl>
      {details !== undefined && <><SharedWithYou table="repairs.request" row={repair.row_id} /><p className="whitespace-pre-wrap">{details}</p></>}
      {may_move && next && (
        <div><Button variant="primary" loading={busy} onClick={() => void act('move', { ...revision, state: next.state })}>{next.label}</Button></div>
      )}
      {desk && (
        <Field label="Give It To">
          <PersonPicker value={null} onChange={(person) => { if (person) void act('assign', { ...revision, assigned_to: person }) }} pickOnly />
        </Field>
      )}
      <ul aria-label="History" className="flex flex-col gap-1 text-sm">
        {history.map((event) => (
          <li key={event.row_id}>
            {event.happened}{event.person && <> to <Person id={event.person} names={names} /></>} by <Person id={event.by} names={names} /> · {fmtDate(event.at.slice(0, 10))}
            {event.note && <p className="text-ink-muted">{event.note}</p>}
          </li>
        ))}
      </ul>
      <Comments table="repairs.repair" row={repair.row_id} changedAt={repair.updated_at} />
    </article>
  )
}

// The shared top bar says which theme it painted: on <html> once it has, and with an event on each change.
const painted = document.documentElement.getAttribute('data-featherbase-theme')
paintTheme(painted === 'light' || painted === 'dark' ? painted : 'device')
window.addEventListener(THEME_CHANGE_EVENT, (event) => paintTheme((event as CustomEvent<{ theme: 'light' | 'dark' }>).detail.theme))
createRoot(document.getElementById('root')!).render(<App />)
