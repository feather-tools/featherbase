// One open ticket. Beside its list: what was asked, one row of pills, then its details and comments. On the whole page:
// the same, with the facts in a column of their own. Comments, files, sharing and history are Featherbase's own parts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Comments, Files, Named, Notice, RecordLink, RecordStar, ShareButton, SharedWithYou, X, cx, unsentWords, type RecordAt, type ShareWords, Button, ChangeButton, smallButtonClasses } from '@featherbase/ui-kit'
import { REQUEST, TICKET, failed, hasFiles, read, type Detail, type RecordData, type Ticket } from '../api'
import { CoveredRowsCard, type Covered } from '../covered-rows'
import { InPlace } from '../custom/InPlace'
import { Timeline } from '../history'
import { PersonLink, said } from '../person-link'
import { given, movesOf, type Move } from '../moves'
import { REPORT_FEEDBACK } from '../report-feedback'
import { ReportFeedbackFacts } from '../report-feedback-facts'
import { RulesCard, type Rule } from '../rules'
import { SubTickets } from '../sub-tickets'
import { Fields, TypeSelect, fieldsOf } from '../ticket-fields'
import { configuredTypes, display, fields as builtIn, kindLabel, learnNames, person, stateLabel, time } from '../ticket-words'
import { nameOf, type Doing } from '../work'
import { Icon, type Concept } from './concepts'
import { isFinished, isUrgent, openFor, statusOf, when } from './logic'
import { Avatar, More, Raiser, Sign, StatusOf, UrgentMark, Who, Small, type Screen } from './parts'

const drawn = (path: string) => <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={path} /></svg>
/** The ticket's history says its type, status and people as the rest of the page does. */
const COMMENT_WORDS = {
  label: (column: string) => ({ owner: 'Raised By', ticket_state: 'Status', assigned_to: 'Assigned To', kind: 'Type', title: 'Subject', public_update: 'Public Update', parent_ticket: 'Part Of', urgent: 'Urgent' })[column],
  value: (column: string, value: unknown) => value === null || value === undefined || value === '' ? undefined : column === 'kind' ? kindLabel(String(value)) : column === 'ticket_state' ? stateLabel(String(value))
    : column === 'assigned_to' || column === 'owner' ? person(value) : column === 'urgent' ? (value ? 'Yes' : 'No') : undefined,
}
const wordsIn = (s: Screen) => ({ ...COMMENT_WORDS, value: (column: string, value: unknown) => (column === 'parent_ticket' && value
  ? <RecordLink table={TICKET} rowId={String(value)} name={s.tickets.find((t) => t.row_id === value)?.title ?? String(value)} canOpen="ask" onNavigate={() => s.move({ ticket: String(value) })} /> : COMMENT_WORDS.value(column, value)) })
const shareWords = (ticket: Ticket): ShareWords => ({
  noun: 'Ticket', made: 'raised it', others: 'everyone in Tickets Support', named: (id) => (id === ticket.assigned_to ? 'assigned to it' : 'raised for them'),
  caution: (name) => `This ticket is private. ${name} will read its message, details and files. Support’s own notes stay hidden.`,
})
type Writing = 'edit' | 'wording' | null
/** A change to the request that is not saved yet, kept as the platform keeps a comment: until it is saved or cancelled. */
type Unsaved = { kind: string; from: string; was: RecordData; values: Record<string, string> }
const EDIT = 'request', unsaved = (s: Screen, id: string) => unsentWords(s.me, TICKET, id)

/** What both ways of showing a ticket need: everything the server says of it, read again whenever the list is. */
function useTicket(s: Screen, ticket: Ticket) {
  const [detail, setDetail] = useState<Detail | null>(null), [error, setError] = useState<string | null>(null), [files, setFiles] = useState(false), [writing, setWriting] = useState<Writing>(() => (unsaved(s, ticket.row_id)?.of(EDIT) ? 'edit' : null))
  useEffect(() => {
    let here = true
    read<Detail>('detail', { row_id: ticket.row_id }).then((d) => { if (!here) return; learnNames(d.names); setDetail(d); setError(null) }, (err) => here && setError(failed(err)))
    return () => { here = false }
  }, [ticket.row_id, s.turn])
  /** A private ticket's files are kept with its private words, for the same people. */
  const filesOn = detail ? (detail.private ? REQUEST : TICKET) : null
  useEffect(() => {
    if (!filesOn || !detail?.details) return
    let here = true
    void hasFiles(filesOn, ticket.row_id).then((has) => here && has && setFiles(true), () => undefined)
    return () => { here = false }
  }, [filesOn, Boolean(detail?.details), ticket.row_id])
  return { detail, error, files, filesOn, writing, setWriting, attach: () => setFiles(true), moves: detail ? movesOf(detail, s.session) : [] }
}
type Open = ReturnType<typeof useTicket>
const mayWord = (s: Screen, t: Ticket, d: Detail | null) => Boolean(d?.details) && (s.session.capabilities.support || t.owner === s.me)

function Actions({ s, ticket, open, at }: { s: Screen; ticket: Ticket; open: Open; at: RecordAt }) {
  const { detail, moves } = open, { work } = s, { support, change_raiser: raises } = s.session.capabilities, open_ = detail?.private === false, readers = open_ ? 'Everyone who opens Tickets can read it.' : 'Only support reads it.', only = open_ ? '' : ', for support only', share = useRef<HTMLSpanElement>(null)
  const cancel = moves.find((m) => m.act === 'cancel'), next = moves.find((m) => !m.bad && !m.aside), made = (m: Move) => (e: { currentTarget: Element }) => work.make(detail!.ticket, m, e.currentTarget)
  const one = (does: (values: Record<string, string>) => Promise<unknown>, words: string) => (values: Record<string, string>) => work.run(async () => { await does(values); return { words } })
  function more(from: Element) {
    if (!detail) return
    const t = detail.ticket, plain = 'text-ink-subtle', shares = share.current?.querySelector('button'), all: Doing[] = []
    if (detail.involved) all.push([t.urgent ? 'Not Urgent' : 'Mark Urgent', () => void work.urgent([t], !t.urgent), { icon: <Icon of={t.urgent ? 'notUrgent' : 'urgent'} /> }])
    if (support && t.assigned_to !== s.me) all.push(['Take It', () => void work.giveTo([t], s.me, nameOf(s.me), from), { icon: <Icon of="person" /> }])
    if (!support && t.assigned_to === s.me) all.push(['Hand Over', () => void work.give([t], from), { icon: <Icon of="person" /> }])
    if (shares) all.push(['Share', () => shares.click(), { icon: <span className={plain}>{drawn('M8 10V2M5 4.8 8 2l3 2.8M3 9v4.5h10V9')}</span> }])
    if (detail.details) all.push(['Attach A File', open.attach, { icon: work.attachIcon }])
    if (mayWord(s, t, detail)) all.push(['Correct The Wording', () => open.setWriting('wording'), { icon: <span className={plain}>{drawn('M11 2.5 13.5 5 5.5 13H3v-2.5z')}</span> }])
    if (raises) all.push(['Change Who Raised It', () => work.ask(ticket, from, { title: 'Change Who Raised It', button: 'Change', note: `It becomes their ticket: they read it, and see who changed it${open_ ? ' and why. Everyone who opens Tickets can still read it.' : 'Why is kept for support. Besides support, whoever it is assigned to, is named on it, or it is shared with can still read it.'}`, fields: RAISER,
      onDone: one((v) => work.on(t, 'change_raiser', v), 'Who raised it changed') }), { icon: <Icon of="raiser" className="!text-ink-subtle" /> }])
    if (support) {
      if (detail.details) all.push(['Edit Request', () => open.setWriting('edit'), { icon: <Icon of="type" className="!text-ink-subtle" /> }])
      all.push([ticket.public_update ? 'Change The Public Update' : 'Write A Public Update', () => work.ask(ticket, from, { title: 'Public Update', button: 'Publish', note: 'How it is going. Everyone who opens Tickets can read it, and it goes in the email when the ticket is resolved.',
        fields: [{ name: 'public_update', label: 'What they may know', type: 'long text', required: true, value: ticket.public_update || undefined }], onDone: one((v) => work.on(ticket, 'edit', v), 'Public update published') }), { icon: <span className={plain}>{drawn('M2.5 6.5v3h2.5l5.5 3v-9L5 6.5zM13 6.5v3')}</span> }])
      // What everyone may read is said in Comments. Those have no way to keep words to support, so only such a note is written here.
      if (!open_) all.push(['Add A Support Note', () => work.ask(ticket, from, { title: 'Add A Support Note', button: 'Add', note: readers, fields: [{ name: 'text', label: 'Note', type: 'long text', required: true }], onDone: one((v) => work.on(t, 'note', v), `Note added${only}`) }), { icon: <Icon of="none" /> }])
      all.push(['Record Evidence', () => work.ask(ticket, from, { title: 'Record Evidence', button: 'Record', note: `What was seen, not what is guessed. ${readers}`, fields: EVIDENCE, onDone: one((v) => work.on(t, 'evidence', { ...given(v), observed_at: new Date(v.observed_at!).toISOString() }), `Evidence recorded${only}`) }), { icon: <Icon of="status" className="!text-ink-subtle" /> }],
        ['Link Work', () => work.ask(ticket, from, { title: 'Link Work', button: 'Link', note: `An issue or a change elsewhere. ${readers}`, fields: [{ name: 'url', label: 'Its address', type: 'url', required: true }], onDone: one((v) => work.on(t, 'link', v), `Work linked${only}`) }), { icon: <Icon of="number" /> }])
    }
    work.choose('More', from, all, { table: TICKET, row: ticket.row_id })
  }
  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2" data-testid="actions">
      {next && <Small data-testid="next" onClick={made(next)}>{next.label}</Small>}
      {cancel && <Small variant="danger" data-testid="cancel" onClick={made(cancel)}>Cancel Ticket</Small>}
      <span className="relative flex">{detail && (detail.details || detail.involved || raises) && <More label="More" onOpen={more} />}
        {/* Featherbase's own Share, opened from "…": its button stays out of sight, its panel opens where it stands.
          The platform says who may share it: an administrator may, without reading it. */}
        {detail?.private && <span ref={share} className="absolute right-0 bottom-0 flex h-0 w-0 justify-end [&_[data-testid=share-button]]:invisible [&_[data-testid=share-button]]:!h-0 [&_[data-testid=share-button]]:!min-h-0 [&_[data-testid=share-button]]:overflow-hidden"><ShareButton table={REQUEST} row={ticket.row_id} words={shareWords(ticket)} onChange={() => void s.reload()} /></span>}</span>
      {!at.phone && (at.full ? <Sign label="Show beside the list" testid="half" onClick={() => at.setFull(false)}>{drawn('M2.5 3.5h11v9h-11zM8.5 3.5v9')}</Sign>
        : <Sign label="Open the full page" testid="full" onClick={() => at.setFull(true)}>{drawn('M9.5 2.5h4v4M13.5 2.5l-5 5M6.5 13.5h-4v-4M2.5 13.5l5-5')}</Sign>)}
      <Sign label="Close" testid="close" onClick={at.close}><X size={17} aria-hidden /></Sign>
    </div>
  )
}
const RAISER = [{ name: 'new_raiser', label: 'Whose ticket it is', type: 'person', required: true }, { name: 'reason', label: 'Reason', type: 'text', required: true }]
const EVIDENCE = [
  { name: 'expected', label: 'What was expected', type: 'text', required: true }, { name: 'observed', label: 'What was seen', type: 'text', required: true }, { name: 'reference', label: 'Where to see it', type: 'text', required: true },
  { name: 'observed_at', label: 'When it was seen', type: 'datetime-local', required: true },
  { name: 'finding', label: 'Finding', type: 'choice', required: true, value: 'confirmed_mismatch', options: [{ value: 'confirmed_mismatch', label: 'Confirmed mismatch' }, { value: 'no_mismatch', label: 'No mismatch found' }, { value: 'inconclusive', label: 'Inconclusive' }] },
  { name: 'root_cause', label: 'Root cause, if known (optional)', type: 'text', required: false },
]
function Title({ s, ticket, detail, className }: { s: Screen; ticket: Ticket; detail: Detail | null; className: string }) {
  const look = cx('font-semibold', className, isFinished(ticket) && '!text-ink-subtle line-through')
  return <>{mayWord(s, ticket, detail) ? <InPlace work={s.work} place={{ row: ticket.row_id, column: 'title' }} value={ticket.title} label="Subject" needed testid="title" words="Subject changed" className={look} />
    : <h2 className={cx('m-0 min-w-0 flex-1 py-1 wrap-anywhere text-ink', look)} data-testid="title">{ticket.title}</h2>}
    <span className="flex h-8 shrink-0 items-center"><RecordStar table={TICKET} row={ticket.row_id} name={ticket.title} size="title" /></span></>
}
export function Part({ title, note, side, children, testid }: { title: string; note?: ReactNode; /** At the end of its heading's line. */ side?: ReactNode; children: ReactNode; testid?: string }) {
  return <section aria-label={title} data-testid={testid} className="grid shrink-0 gap-1.5"><div className="flex min-w-0 flex-wrap items-center gap-2"><h3 className="m-0 flex items-baseline gap-2 text-sm font-semibold text-ink">{title}{note && <span className="text-[13px] font-normal text-ink-subtle">{note}</span>}</h3>{side && <span className="ml-auto">{side}</span>}</div>{children}</section>
}
const Fold = ({ title, note, children, testid }: { title: string; note: string; children: ReactNode; testid: string }) =>
  <details className="group/fold shrink-0" data-testid={testid}><summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-semibold text-ink focus-visible:outline-2 focus-visible:outline-focus [&::-webkit-details-marker]:hidden"><ChevronDown size={14} aria-hidden className="-rotate-90 text-ink-subtle transition-transform group-open/fold:rotate-0" />{title}<span className="text-[13px] font-normal text-ink-subtle">{note}</span></summary><div className="grid gap-3 pt-1.5 pl-[1.375rem]">{children}</div></details>
export function FactList({ facts }: { facts: [string, ReactNode][] }) {
  return <dl className="m-0 grid grid-cols-[9.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">{facts.map(([label, value]) => <div key={label} className="contents"><dt className="text-ink-subtle">{label}</dt><dd className="m-0 wrap-anywhere whitespace-pre-wrap text-ink">{value}</dd></div>)}</dl>
}
/** A ticket's details in the words of its type. */
function detailsOf(ticket: Ticket, d: Detail): [string, ReactNode][] {
  const values = d.details ?? {}, type = configuredTypes[ticket.kind], shown = (v: unknown) => v !== undefined && v !== null && v !== ''
  if (type) return type.fields.filter((f) => shown(values[f.name])).map((f) => [f.label, f.type === 'person' && typeof values[f.name] === 'string' ? <PersonLink id={String(values[f.name])} given={d.labels?.[f.name] as string | undefined} /> : display(d.labels?.[f.name] ?? values[f.name])])
  const labels = new Map((builtIn[ticket.kind] ?? []).map(([k, l]) => [k, l]))
  return Object.entries(values).filter(([k, v]) => k !== 'original' && k !== 'open' && shown(v)).map(([k, v]) => [labels.get(k) ?? stateLabel(k), said(v)])
}
function EditRequest({ s, d, close }: { s: Screen; d: Detail; close: () => void }) {
  const t = d.ticket, kept = unsaved(s, t.row_id), [left] = useState(() => kept?.of<Unsaved>(EDIT))
  const [was] = useState(left?.was ?? d.details ?? {}), [from] = useState(left?.from ?? t.kind), [kind, setKind] = useState(left?.kind ?? from), [busy, setBusy] = useState(false), [touched, setTouched] = useState(Boolean(left))
  const [values, setValues] = useState<Record<string, string>>(() => left?.values ?? Object.fromEntries(Object.entries(was).filter(([k, v]) => k !== 'original' && k !== 'open' && typeof v === 'string').map(([k, v]) => [k, v as string])))
  const fields = fieldsOf(kind)
  useEffect(() => { if (touched) kept?.keep(EDIT, { kind, from, was, values } satisfies Unsaved) }, [touched, kind, values])
  const done = () => { kept?.keep(EDIT, null); close() }
  return (
    <form className="grid shrink-0 gap-3 rounded-lg bg-subtle p-4" data-testid="edit-request" data-touched={touched || undefined} onSubmit={async (e) => {
      e.preventDefault(); setBusy(true)
      const details = Object.fromEntries(fields.filter((f) => values[f.name] !== undefined && (kind !== from || values[f.name] !== (was[f.name] ?? ''))).map((f) => [f.name, values[f.name]!]))
      if (await s.work.run(async () => { await s.work.on(t, 'edit', { ...(kind === from ? {} : { kind }), ...(Object.keys(details).length ? { details } : {}) }); return { words: 'Request saved' } })) done()
      else setBusy(false)
    }}>
      <label className="grid gap-1.5 text-[13px] text-ink-subtle">Type<TypeSelect value={kind} onChange={(next) => { setTouched(true); setKind(next) }} /></label>
      {kind !== from && <p className="m-0 text-[13px] text-ink-subtle">{kind === 'access' ? 'Its status starts again at verification, and it stays an access request: this cannot be changed back.' : 'Its status starts again.'}</p>}
      <Fields fields={fields} values={values} onChange={(name, value) => { setTouched(true); setValues((v) => ({ ...v, [name]: value })) }} />
      {t.kind === 'access' && <p className="m-0 text-[13px] text-ink-subtle">Changing who it is for, or what they may do, means checking it again.</p>}
      <div className="flex gap-2"><Button type="submit" disabled={busy} variant="primary" className="min-h-8 !text-sm" data-testid="save-request">Save Request</Button><Small disabled={busy} variant="quiet" onClick={done}>Cancel</Small></div>
    </form>
  )
}
const factsOf = (values: RecordData): [string, ReactNode][] => Object.entries(values).filter(([k, v]) => !/_key$|^operation$/.test(k) && v !== null && v !== '').map(([k, v]) => [stateLabel(k === 'by' ? 'Recorded by' : k === 'at' ? 'When' : k), k === 'at' ? time(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : said(v)])

/** What was asked, everything that hangs from it, and the conversation. `children`: what stands between. */
function Reading({ s, ticket, open, children }: { s: Screen; ticket: Ticket; open: Open; children?: ReactNode }) {
  const { detail: d, writing, setWriting } = open, support = s.session.capabilities.support, everyone = d?.private === false, words = useMemo(() => wordsIn(s), [s.tickets])
  if (!d) return <>{children}{open.error ? <p role="alert" className="m-0 text-sm text-negative">{open.error}</p> : <p className="m-0 text-sm text-ink-subtle">Loading…</p>}</>
  const link = d.details?.open as { label?: unknown; href?: unknown } | undefined, href = typeof link?.href === 'string' && /^\/(?![/\\])/.test(link.href) ? link.href : null
  const facts = ticket.kind === REPORT_FEEDBACK ? [] : detailsOf(ticket, d), earlier = d.originalHistory ?? [], own = [...(d.moveHistory ?? []), ...(!support ? d.privateEvents ?? [] : []), ...(d.sharing ?? []).map((x) => ({ ...x, operation: x.action }))]
  const evidence = (d.privateEvents ?? []), rules = (d.rules ?? []) as Rule[]
  const mutate = (name: string, payload: RecordData) => s.work.run(async () => { await s.work.on(d.ticket, name, payload); return { words: 'Saved' } })
  return (
    <>
      {d.details ? <>
        {writing === 'wording' ? <div className="grid shrink-0 gap-1.5"><InPlace work={s.work} place={{ row: ticket.row_id, column: 'original' }} value={String(d.details.original ?? '')} label="What was asked" needed many field testid="wording" words="Wording corrected" className="text-sm" />
          <span className="flex items-center gap-2 text-[13px] text-ink-subtle">The earlier wording is kept.<Small variant="quiet" className="!min-h-7 px-2" onClick={() => setWriting(null)}>Done</Small></span></div>
          : <div className="grid shrink-0 gap-1"><p className="m-0 max-h-[40vh] overflow-auto rounded-lg bg-fill px-3 py-2 text-sm wrap-anywhere whitespace-pre-wrap text-ink" data-testid="message">{String(d.details.original ?? '')}</p>
            <span className="text-[13px] text-ink-subtle" data-testid="who-reads">{everyone ? 'Everyone who opens Tickets can read this' : 'Private: the person who raised it, whoever it is assigned to, support, and people it is shared with'}</span></div>}
      </> : <Notice><span data-testid="private">This ticket’s message and details are private. The person who raised it, the person it is assigned to, support, and people it is shared with can read them.</span></Notice>}
      {children}
      {d.private && <SharedWithYou table={REQUEST} row={ticket.row_id} />}
      {href && <a className={smallButtonClasses('self-start no-underline')} href={href} target="_blank" rel="noreferrer">{String(link!.label)} →</a>}
      {ticket.public_update && <Part title="Public Update" testid="public-update"><p className="m-0 text-sm wrap-anywhere whitespace-pre-wrap text-ink">{ticket.public_update}</p></Part>}
      {writing === 'edit' && <EditRequest s={s} d={d} close={() => setWriting(null)} />}
      {writing !== 'edit' && facts.length > 0 && <Part title="Request Details" testid="details"><FactList facts={facts} /></Part>}
      {ticket.kind === REPORT_FEEDBACK && d.details && <ReportFeedbackFacts values={d.details} />}
      <SubTickets s={s} tickets={d.children ?? []} />
      <CoveredRowsCard covered={d.coveredRows as Covered | undefined} setup={s.session.canManage ? d.coveredRowsSetup : undefined} />
      <RulesCard rules={rules} tables={configuredTypes[ticket.kind] ? d.ruleTables : undefined} owners={s.session.people ?? []} me={s.me} mutate={mutate} busy={false} />
      {open.files && open.filesOn && d.details && <Files table={open.filesOn} row={ticket.row_id} />}
      {support && <Fold title="What Was Done" note={`${evidence.length ? `${evidence.length} ${evidence.length === 1 ? 'entry' : 'entries'}` : 'nothing recorded'}${everyone ? '' : ', only support reads it'}`} testid="support-only">
        {d.verification && <Part title="Verification"><FactList facts={factsOf(d.verification)} /></Part>}
        {d.approval && <Part title="Decision"><FactList facts={factsOf(d.approval)} /></Part>}
        <Timeline events={evidence} /></Fold>}
      {own.length > 0 && <Fold title={support ? 'Sharing' : 'What Was Done'} note={`${own.length} ${own.length === 1 ? 'entry' : 'entries'}`} testid="what-was-done"><Timeline events={own} /></Fold>}
      {(d.events.length > 1 || (d.events.length === 1 && d.events[0]!.text !== ticket.public_update)) && <Fold title="Earlier Updates" note={String(d.events.length)} testid="updates"><Timeline events={d.events} /></Fold>}
      {earlier.length > 0 && <Fold title="Earlier Wording" note={String(earlier.length)} testid="earlier">{earlier.map((h, i) => <p key={i} className="m-0 text-sm whitespace-pre-wrap text-ink-muted">“{String(h.text)}” <span className="text-ink-subtle">replaced by {said(h.replaced_by)}, {time(h.replaced_at)}</span></p>)}</Fold>}
      <div className="grid shrink-0 gap-1">
        {d.private && <p className="m-0 text-[13px] text-ink-subtle" data-testid="comments-open">Everyone who opens Tickets can read the comments below.</p>}
        {/* On a narrow page its row of filters is wider than the page: it scrolls by itself. */}
        <div data-testid="conversation" className="[&_[aria-label=Show]]:max-w-full [&_[aria-label=Show]]:overflow-x-auto"><Comments table={TICKET} row={ticket.row_id} changedAt={ticket.updated_at} words={words} /></div>
      </div>
    </>
  )
}
const ParentLink = ({ s, parent }: { s: Screen; parent: Ticket }) => <span className="min-w-0 truncate [&_a]:text-ink [&_a:hover]:text-action"><RecordLink table={TICKET} rowId={parent.row_id} name={parent.title} onNavigate={() => s.move({ ticket: parent.row_id })} /></span>
const raised = (t: Ticket) => [when(t.created_at), openFor(t)].filter(Boolean).join(', ')

/** The ticket beside its list; on a phone, over the whole page. */
export function Half({ s, ticket, at }: { s: Screen; ticket: Ticket; at: RecordAt }) {
  const { work } = s, open = useTicket(s, ticket), status = statusOf(ticket), gives = work.mayGive(ticket)
  const pill = (label: string, testid: string, onOpen: (at: Element) => void, inside: ReactNode, menu: 'menu' | 'dialog' = 'dialog') =>
    <Small aria-label={label} aria-haspopup={menu} data-testid={testid} onClick={(e) => onOpen(e.currentTarget)} className="max-w-full min-w-0 !gap-1 !px-1 !text-[13px]">{inside}</Small>
  const who = ticket.assigned_to ? <><Avatar id={ticket.assigned_to} /><span className="truncate">{gives ? nameOf(ticket.assigned_to) : <PersonLink id={ticket.assigned_to} />}</span></> : <Named icon={<Icon of="person" />}>{gives ? 'Assign' : 'Nobody Yet'}</Named>
  return (
    <>
      <div className="flex min-h-[3.25rem] shrink-0 items-center gap-2 px-3.5 pt-1"><span className="min-w-0 flex-1 truncate pl-1.5 text-[13px] text-ink-subtle" data-testid="number">{ticket.row_id}</span><Actions s={s} ticket={ticket} open={open} at={at} /></div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-5 pb-5" data-testid="ticket">
        <div className="flex shrink-0 items-start gap-3"><Title s={s} ticket={ticket} detail={open.detail} className="text-xl leading-7" /></div>
        <Reading s={s} ticket={ticket} open={open}>
          <div className="flex shrink-0 flex-wrap items-center gap-1" data-testid="facts">
            {pill(`Status: ${status.name}`, 'status', (from) => void work.chooseStatus(ticket, from), <StatusOf status={status} />, 'menu')}
            {gives ? pill(`Assigned To: ${ticket.assigned_to ? nameOf(ticket.assigned_to) : 'Nobody yet'}`, 'assign', (from) => void work.give([ticket], from), who) : <span className="inline-flex max-w-full min-w-0 items-center gap-1 px-1 text-[13px] text-ink" data-testid="assign">{who}</span>}
            {isUrgent(ticket) && (open.detail?.involved ? pill('Urgency: Urgent', 'urgency', (from) => work.urgency([ticket], from), <UrgentMark />, 'menu') : <span className="px-1"><UrgentMark /></span>)}
            <Named icon={<Icon of="type" size={14} />} className="px-1 text-[13px] text-ink-muted">{kindLabel(ticket.kind)}</Named>
            {open.detail?.parent && <span className="flex min-w-0 items-center gap-1 px-1 text-[13px] text-ink-subtle">Part of <ParentLink s={s} parent={open.detail.parent} /></span>}
            <Named icon={<Icon of="raiser" size={14} />} className="!gap-1 px-1 text-[13px] text-ink-subtle"><span data-testid="raised" title={new Date(ticket.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Kolkata' })}>Raised by <Raiser ticket={ticket} /> {raised(ticket)}</span></Named>
          </div>
        </Reading>
      </div>
    </>
  )
}
export function Full({ s, ticket, at }: { s: Screen; ticket: Ticket; at: RecordAt }) {
  const { work } = s, open = useTicket(s, ticket), status = statusOf(ticket), gives = work.mayGive(ticket), parent = open.detail?.parent
  const fact = (of: Concept, label: string, says: ReactNode, testid?: string, onOpen?: (at: Element) => void, menu: 'menu' | 'dialog' = 'dialog', value = '') => <>
    <dt className="flex h-9 items-center text-[13px] text-ink-subtle"><Named icon={<Icon of={of} />} className="!gap-2">{label}</Named></dt>
    <dd className="m-0 flex min-h-9 min-w-0 items-center text-sm text-ink" data-testid={onOpen ? undefined : testid}>{onOpen ? <ChangeButton label={`${label}: ${value}`} menu={menu} testid={testid!} onOpen={onOpen}>{says}</ChangeButton> : says}</dd></>
  return (
    <>
      <header className="flex min-h-[3.25rem] shrink-0 items-start gap-3 border-b border-border px-5 py-2"><Title s={s} ticket={ticket} detail={open.detail} className="text-base" /><Actions s={s} ticket={ticket} open={open} at={at} /></header>
      {/* With little room (a record of the platform's beside it) its facts go above what is to be read. */}
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_20rem] @max-2xl:flex @max-2xl:flex-col @max-2xl:overflow-auto" data-testid="ticket">
        <div className="flex min-h-0 flex-col gap-4 overflow-auto px-5 py-4 @max-2xl:shrink-0 @max-2xl:overflow-visible"><Reading s={s} ticket={ticket} open={open} /></div>
        <dl className="m-0 grid grid-cols-[7.25rem_minmax(0,1fr)] content-start gap-y-0.5 overflow-auto border-l border-border bg-subtle px-4 py-3 @max-2xl:order-first @max-2xl:shrink-0 @max-2xl:grid-cols-[6.75rem_minmax(0,1fr)_6.75rem_minmax(0,1fr)] @max-2xl:border-l-0 @max-2xl:border-b" data-testid="facts">
          {fact('status', 'Status', <StatusOf status={status} />, 'status', (from) => void work.chooseStatus(ticket, from), 'menu', status.name)}
          {fact('person', 'Assigned To', ticket.assigned_to ? <Who id={ticket.assigned_to} link={!gives} /> : <span className="text-ink-subtle">{gives ? 'Assign' : 'Nobody Yet'}</span>, 'assign', gives ? (from) => void work.give([ticket], from) : undefined, 'dialog', ticket.assigned_to ? nameOf(ticket.assigned_to) : 'Nobody yet')}
          {fact('urgent', 'Urgency', ticket.urgent ? <UrgentMark /> : 'Not Urgent', 'urgency', open.detail?.involved ? (from) => work.urgency([ticket], from) : undefined, 'menu', ticket.urgent ? 'Urgent' : 'Not Urgent')}
          {fact('raiser', 'Raised By', <Raiser ticket={ticket} />, 'raiser')}
          {fact('type', 'Type', <span className="truncate" title={kindLabel(ticket.kind)}>{kindLabel(ticket.kind)}</span>)}
          {parent && fact('all', 'Part Of', <ParentLink s={s} parent={parent} />)}
          {fact('number', 'Number', ticket.row_id, 'number')}
          {fact('added', 'Raised', <span data-testid="raised" title={time(ticket.created_at)}>{raised(ticket)}</span>)}
          {fact('updated_at', 'Last Updated', <span data-testid="updated" title={time(ticket.updated_at)}>{when(ticket.updated_at)}</span>)}
        </dl>
      </div>
    </>
  )
}
