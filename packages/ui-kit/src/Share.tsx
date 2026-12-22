// Sharing one record with one person (#1661), the same in the Admin and on any package's page (#1653). It reads and
// writes through the page's PlatformCalls (platform.ts). Who may share, how much and with whom is the server's answer.
import { useEffect, useId, useRef, useState, type RefObject } from 'react'
import type { RecordShares, ShareMay } from 'shared'
import { Button, buttonClasses, iconButtonClasses } from './Button'
import { raisedClasses } from './Card'
import { tagClasses } from './Chip'
import { activityPath } from './Comments'
import { cx } from './cx'
import { inputClasses, labelClasses } from './Field'
import { fmtDate } from './format'
import { UserRound, X } from './icons'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { PersonLabel } from './PersonLabel'
import { usePlatform, usePlatformChange, usePlatformRead } from './platform'
import { RecordLink, useCanOpen } from './RecordLink'
import { useTopLayer } from './TopLayer'
import { Segmented } from './Segmented'

/** Where one record's shares are read; also the topic a change to them touches. */
export const sharesPath = (table: string, row: string) => `/api/shares/${encodeURIComponent(table)}/${encodeURIComponent(row)}`

/** What a page says in its own words about its records, where "record" and "made it" are not them. */
export interface ShareWords {
  /** What the record is called: "Record", "Ticket". */
  noun?: string
  /** Its maker, and each person its app named: "raised it", "assigned to it". */
  made?: string
  named?: (person: string) => string
  /** Everyone else who opens it: "everyone in Tickets Support". */
  others?: string
  /** Shown before sharing, for a record that is private. */
  caution?: (person: string) => string
}

const LEVEL: Record<ShareMay, string> = { view: 'View Only', edit: 'May Edit' }
const LEVELS = [{ value: 'view' as const, label: LEVEL.view }, { value: 'edit' as const, label: LEVEL.edit }]
const day = (iso: string) => fmtDate(iso.slice(0, 10))
const localDay = (instant: string) => { const d = new Date(instant); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
/** A refusal says why in the platform's words; anything else was not answered. */
const said = (err: unknown, otherwise: string) => (err as { status?: number }).status ? (err as Error).message : otherwise

function Person({ id, name }: { id: string; name: string }) {
  return <RecordLink table="Person" rowId={id} name={name} canOpen="ask" />
}

/**
 * The Share button of one record and the panel it opens: share it with a person, see who has it, take it back.
 * Someone who may not share the record sees nothing.
 * `onChange` runs after each change, for a page that shows the record's history.
 */
export function ShareButton({ table, row, words = {}, onChange }: {
  table: string; row: string; words?: ShareWords; onChange?: () => void
}) {
  const { data } = usePlatformRead<RecordShares>(sharesPath(table, row))
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const panel = useId()
  if (!data || (!data.may_give && !data.why)) return null
  const close = () => { setOpen(false); button.current?.focus() }
  return (
    <div className="relative" onKeyDown={(e) => { if (open && e.key === 'Escape') { e.stopPropagation(); close() } }}>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? panel : undefined}
        onClick={() => setOpen(!open)} className={buttonClasses()} data-testid="share-button">
        <UserRound aria-hidden size={16} />Share{data.shares.length > 0 && ` · ${data.shares.length}`}
      </button>
      {open && <SharePanel id={panel} table={table} row={row} data={data} words={words} onChange={onChange} onClose={close} anchor={button} />}
    </div>
  )
}

function SharePanel({ id, table, row, data, words, onChange, onClose, anchor }: {
  id: string; table: string; row: string; data: RecordShares; words: ShareWords; onChange?: () => void; onClose: () => void
  anchor: RefObject<HTMLButtonElement | null>
}) {
  const noun = words.noun ?? 'Record'
  // Over the page, not inside it: a form that scrolls by itself would cut the panel off.
  const panel = useRef<HTMLElement>(null)
  useTopLayer(true, panel, anchor, 'below-end')
  const calls = usePlatform()
  const changed = usePlatformChange()
  const opensPeople = useCanOpen('Person')
  const [picked, setPicked] = useState<{ row_id: string; label: string } | null>(null)
  const [level, setLevel] = useState<ShareMay>('view')
  const [until, setUntil] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const ends = useId()
  const others = words.others ?? `everyone whose role reads ${data.table_label}`
  const mayEdit = data.may_give === 'edit'

  async function change(run: () => Promise<unknown>, message: string) {
    setBusy(true); setError(''); setDone('')
    try {
      await run()
      setDone(message)
      return true
    } catch (err) {
      setError(said(err, 'The platform did not answer. Try again.'))
      return false
    } finally {
      // Drawn from the server either way: a refusal often means someone else changed it first.
      // The record's history says whom it is shared with, so that is read again too.
      await changed(sharesPath(table, row), activityPath(table, row))
      setBusy(false)
      onChange?.()
    }
  }
  async function share() {
    if (!picked) return
    const name = picked.label.split(' · ')[0]!
    if (await change(() => calls.post('/api/shares', { table, row_id: row, person: picked.row_id, may: mayEdit ? level : 'view', ends_on: until || null }),
      `Shared with ${name}. They are notified; send them this page’s address so they can open it.`)) { setPicked(null); setLevel('view'); setUntil('') }
  }

  return (
    <section ref={panel} id={id} role="dialog" aria-label={`Share this ${noun.toLowerCase()}`} data-testid="share-panel"
      className={raisedClasses('absolute top-full right-0 z-20 mt-2 flex w-[37rem] max-w-[calc(100vw-2rem)] flex-col gap-4 overflow-y-auto p-5 text-left text-ink')}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[15px] font-semibold text-ink">Share This {noun}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className={iconButtonClasses()}><X aria-hidden size={18} /></button>
      </div>
      {done && <Notice tone="positive">{done}</Notice>}
      {error && <Notice tone="negative">{error}</Notice>}
      {!data.may_give ? <Notice>{data.why}</Notice> : <Writes>
        {picked ? (
          <div className="flex flex-col gap-4">
            {words.caution && <Notice tone="caution">{words.caution(picked.label.split(' · ')[0]!)}</Notice>}
            <div className="flex items-center gap-3">
              <div className="min-w-0 flex-1 text-sm"><PersonLabel rowId={picked.row_id} name={picked.label} canOpen={opensPeople} className="w-full" /></div>
              {mayEdit ? <Segmented label="What they may do" options={LEVELS} value={level} onChange={setLevel} /> : <span className={tagClasses()}>{LEVEL.view}</span>}
              <button type="button" aria-label="Choose someone else" onClick={() => setPicked(null)} className={iconButtonClasses()}><X aria-hidden size={18} /></button>
            </div>
            <div>
              <label className={labelClasses()} htmlFor={ends}>Until (optional)</label>
              <input id={ends} type="date" min={data.today} value={until} onChange={(e) => setUntil(e.target.value)} className={inputClasses('w-44')} />
              <p className="mt-1 text-xs text-ink-muted">It ends by itself after this day. Leave it empty for no end.</p>
            </div>
            <div><Button variant="primary" disabled={busy} onClick={() => void share()} data-testid="share-give">Share</Button></div>
          </div>
        ) : <FindPerson taken={data.shares.map((s) => s.person)} onPick={(person) => { setPicked(person); setDone(''); setError('') }} />}
      </Writes>}
      {data.may_give && <div className="flex flex-col gap-2">
        <h3 className="text-[13px] font-medium text-ink">Shared With</h3>
        {data.shares.length === 0 && <p className="text-sm text-ink-muted">Nobody yet.</p>}
        <Writes>
          <ul className="flex flex-col gap-3">
            {data.shares.map((s) => (
              <li key={s.id} data-testid="share-row">
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1 text-sm"><PersonLabel rowId={s.person} name={s.name} label={s.label} canOpen={opensPeople} className="w-full" /></div>
                  {mayEdit ? <Segmented label={`What ${s.name} may do`} options={LEVELS} value={s.may}
                    onChange={(next) => { if (!busy && next !== s.may) void change(() => calls.patch(`/api/shares/${encodeURIComponent(s.id)}`, { may: next }), next === 'edit' ? `${s.name} may edit this ${noun.toLowerCase()}.` : `${s.name} can view this ${noun.toLowerCase()}, not change it.`) }} />
                    : <span className={tagClasses()}>{LEVEL[s.may]}</span>}
                  {s.may_change && <button type="button" disabled={busy} aria-label={`Take Back: ${s.name}`} className={buttonClasses({ variant: 'quiet' })}
                    onClick={() => void change(() => calls.delete(`/api/shares/${encodeURIComponent(s.id)}`), `${s.name} can no longer open this ${noun.toLowerCase()} through sharing.`)}>Take Back</button>}
                </div>
                <p className="text-xs text-ink-muted">Shared by <Person id={s.shared_by} name={s.shared_by_name} />, {day(localDay(s.shared_at))}{s.ends_on && ` · ends ${day(s.ends_on)}`}</p>
              </li>
            ))}
          </ul>
        </Writes>
      </div>}
      {data.may_give && <div className="flex flex-col gap-1">
        <h3 className="text-[13px] font-medium text-ink">Can Already Open It</h3>
        <p className="text-xs text-ink-muted" data-testid="share-already">
          {data.already.map((a) => <span key={a.person}><Person id={a.person} name={a.name} /> ({a.why === 'made it' ? words.made ?? a.why : words.named?.(a.person) ?? a.why}), </span>)}
          {data.already.length > 0 ? `and ${others}` : others[0]!.toUpperCase() + others.slice(1)}.
        </p>
      </div>}
    </section>
  )
}

/** Finds a person as the viewer may look people up; whoever has the record already is left out. */
function FindPerson({ taken, onPick }: { taken: string[]; onPick: (person: { row_id: string; label: string }) => void }) {
  const [text, setText] = useState('')
  const [asked, setAsked] = useState('')
  const input = useId()
  useEffect(() => {
    const wait = setTimeout(() => setAsked(text.trim()), 200)
    return () => clearTimeout(wait)
  }, [text])
  const found = usePlatformRead<{ people: { row_id: string; label: string }[] }>(asked ? `/api/people/pick?q=${encodeURIComponent(asked)}` : null)
  const people = found.data?.people.filter((p) => !taken.includes(p.row_id))
  return (
    <div>
      <label className={labelClasses()} htmlFor={input}>Person</label>
      <input id={input} type="search" autoFocus autoComplete="off" placeholder="Name or employee code" value={text} onChange={(e) => setText(e.target.value)} className={inputClasses('w-full')} />
      {asked && found.error && <p role="alert" className="mt-1 text-xs text-negative">{(found.error as { status?: number }).status === 403 ? 'You can’t look people up here, so you can’t choose anyone to share with.' : 'People could not be read.'}</p>}
      {asked && people && !found.error && (people.length === 0
        ? <p className="mt-1 text-xs text-ink-muted" role="status">Nobody found, or they have it already.</p>
        : <ul className="mt-1 flex flex-col" data-testid="share-matches">
          {people.map((p) => <li key={p.row_id}><button type="button" onClick={() => onPick(p)} className={buttonClasses({ variant: 'quiet', className: cx('h-auto w-full justify-start py-1.5 text-left') })}>{p.label}</button></li>)}
        </ul>)}
    </div>
  )
}

/** Tells someone who opens a record through a share who shared it, what they may do and when it ends. */
export function SharedWithYou({ table, row, className }: { table: string; row: string; className?: string }) {
  const { data } = usePlatformRead<RecordShares>(sharesPath(table, row))
  const mine = data?.mine
  if (!mine) return null
  return (
    <Notice className={className}>
      <span data-testid="shared-with-you"><Person id={mine.shared_by} name={mine.shared_by_name} /> shared this with you on {day(localDay(mine.shared_at))}. You {mine.may === 'edit' ? 'may edit it' : 'can view it, not change it'}.{mine.ends_on && ` It ends after ${day(mine.ends_on)}.`}</span>
    </Notice>
  )
}
