// The tickets every screen shows, read again whenever they change anywhere on the page, and every change to them. A
// change is one of the server's actions on one ticket at the version it was read, so many tickets are changed one after
// another, and those that are refused are said, with why.
import { useCallback, useEffect, useRef, useState } from 'react'
import { ChoiceMenu, STARS_TOPIC, Upload, anchorOf, onPlatformChange, unsentWords, usePlatformChange, useToast, type Anchor, type DoneChange as Said, type PickOption } from '@featherbase/ui-kit'
import { act, changedMeanwhile, client, failed, reached, lastToRename, outOfDate, read, TICKET, type Detail, type Session, type Ticket } from './api'
import { AskMenu, PeopleMenu, RecordMenu, type Asking } from './custom/PickMenu'
import { Icon, StatusIcon } from './layouts/concepts'
import { isFinished, saidOfMany, statusOf } from './layouts/logic'
import { movesOf, rulesLeft, whyNoMoves, type Move } from './moves'
import { configuredTypes, endsUndone, kindLabel, learnNames, learnTypes, person } from './ticket-words'

/** Each ticket's version as this page last read it. A form opened before that still saves over what the page now shows,
 *  and never over what it has not read. */
const versions = new Map<string, string>()
const seen = (t: Ticket) => { if ((versions.get(t.row_id) ?? '') < t.updated_at) versions.set(t.row_id, t.updated_at); return t }

export function useTickets() {
  const [tickets, setTickets] = useState<Ticket[] | undefined>(), [session, setSession] = useState<Session | undefined>(), [error, setError] = useState<string | null>(null), [old, setOld] = useState(false)
  /** Goes up each time the tickets were read, so that an open one is read again too. */
  const [turn, setTurn] = useState(0), asked = useRef(0), begun = useRef(false)
  /** Who this is, and what each type asks: read once. A read that failed is made again with the next one (#1745), and
   *  not knowing whether they manage Featherbase only hides Set Up Tickets. */
  const begin = useCallback(async () => {
    const [now, form, who] = await Promise.all([read<Session>('session'), read<{ types: unknown }>('form'), client.signedIn<{ capabilities?: { manage?: boolean } }>().catch(() => null)])
    learnTypes(form.types)
    learnNames(Object.fromEntries((now.people ?? []).map((p) => [p.row_id, p.full_name])))
    setSession({ ...now, canManage: who?.capabilities?.manage === true })
    begun.current = who !== null
  }, [])
  const reload = useCallback(async () => {
    const ask = ++asked.current
    try {
      if (!begun.current) await begin()
      const all = await read<{ tickets: Ticket[]; names?: unknown }>('queue', { sub_tickets: true })
      if (ask !== asked.current) return
      learnNames(all.names)
      all.tickets.forEach(seen)
      // The newest first, as the numbers go.
      setTickets([...all.tickets].sort((a, b) => b.created_at.localeCompare(a.created_at)))
      setTurn((n) => n + 1)
      setError(null)
    } catch (err) { if (ask === asked.current) { setError(failed(err)); setOld(outOfDate(err)) } }
  }, [begin])
  useEffect(() => { void reload() }, [reload])
  // A change made by a platform part (Comments, Files) names the Table's topics: read again.
  useEffect(() => onPlatformChange((topics) => { if (topics.some((t) => t.includes(TICKET))) void reload() }), [reload])
  return { tickets, session, error, reload, turn, outOfDate: old }
}

/** While there are words that are not saved, the browser asks before the page is closed or reloaded. */
export function useLeaveWarning(on: boolean) {
  useEffect(() => {
    if (!on) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [on])
}

type Menu =
  | { kind: 'person'; anchor: Anchor; tickets: Ticket[]; people: { row_id: string; full_name: string }[]; hands?: boolean }
  | { kind: 'list'; anchor: Anchor; label: string; options: PickOption[]; pick: (option: string) => void; /** Whose menu it is: its last line opens that in Featherbase. */ record?: { table: string; row: string } }
  | ({ kind: 'ask'; anchor: Anchor } & Asking)

/** A text a person changes where it stands: a ticket's title, or its message. */
export interface Place { row: string; column: 'title' | 'original' }
/** Words that could not be saved, kept until this person decides. `now`: what somebody else wrote there meanwhile. */
export interface Draft { mine: string; was: string; now?: string; who?: string; why?: string }
export const placeKey = (p: Place) => `${p.row}/${p.column}`
export type Doing = [string, () => void, Omit<PickOption, 'label'>?]
const at = (x: Element | Anchor): Anchor => (x instanceof Element ? anchorOf(x) : x)
const NOTHING: Session = { user: { row_id: '' }, capabilities: { support: false, verify: false, fulfill: false } }

export function useWork(session: Session = NOTHING, readAgain: () => Promise<void>, /** Which list and ticket the page shows. */ shows: string) {
  const changed = usePlatformChange()
  /** A starred ticket's title, and whether it is finished, show in the sidebar too (#1683). */
  const reload = async () => { void changed(STARS_TOPIC); await readAgain() }
  const toast = useToast(), me = session.user.row_id, support = session.capabilities.support
  const [said, setSaid] = useState<Said | null>(null), [menu, setMenu] = useState<Menu | null>(null), [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const setDraft = (place: Place, draft: Draft | null) => setDrafts(({ [placeKey(place)]: _, ...rest }) => (draft ? { ...rest, [placeKey(place)]: draft } : rest))
  useLeaveWarning(Object.keys(drafts).length > 0)
  const tell = (message: string) => toast({ tone: 'negative', message })
  const named = (t: Pick<Ticket, 'title'>) => `"${t.title}"`
  const detailOf = async (id: string) => { const d = await read<Detail>('detail', { row_id: id }); learnNames(d.names); seen(d.ticket); return d }

  /** Does the work, says it, and reads again. False when it was refused, which a toast then explains. */
  async function run(work: () => Promise<Said>): Promise<boolean> {
    let done = true
    try { setSaid(await work()); setMenu(null) } catch (err) {
      done = false
      tell(changedMeanwhile(err) ? 'Somebody changed this ticket meanwhile. Here is how it is now: look, and try again' : failed(err))
    }
    await reload()
    return done
  }
  async function undo() {
    const was = said
    setSaid(null)
    if (!was?.undo) return
    try { await was.undo() } catch (err) { tell(failed(err)) }
    await reload()
  }
  /** `exact`: only over this very version, for taking a change back. */
  const on = (t: Ticket, name: string, values: Record<string, unknown> = {}, exact = false) =>
    act(name, { row_id: t.row_id, updated_at: exact ? t.updated_at : versions.get(t.row_id) ?? t.updated_at, ...values }).then((r) => seen(r.ticket))
  /** The same to each of them, one after another; what was refused does not stop the rest. */
  async function each(tickets: Ticket[], does: (t: Ticket) => Promise<Ticket>, one: (t: Ticket, now: Ticket) => string | Promise<string>, many: string | ((done: [Ticket, Ticket][]) => Promise<string>), back?: (now: Ticket, was: Ticket) => Promise<unknown>): Promise<Said> {
    if (tickets.length === 1) {
      const now = await does(tickets[0]!)
      return { words: await one(tickets[0]!, now), ...(back ? { undo: async () => { await back(now, tickets[0]!) } } : {}) }
    }
    const done: [Ticket, Ticket][] = [], refused: string[] = []
    for (const t of tickets) try { done.push([await does(t), t]) } catch (err) { refused.push(changedMeanwhile(err) ? 'changed meanwhile' : failed(err)) }
    if (!done.length) throw new Error([...new Set(refused)].join('; '))
    return { words: saidOfMany(done.length, typeof many === 'string' ? many : await many(done), refused), ...(back ? { undo: async () => {
      let left = 0
      for (const [now, was] of done) try { await back(now, was) } catch { left++ }
      if (left) throw new Error(`${done.length - left} of ${done.length} put back. The rest were changed since`)
    } } : {}) }
  }

  const urgent = (tickets: Ticket[], yes: boolean) => run(() => each(tickets, (t) => on(t, 'set_urgent', { urgent: yes }), (t) => `${named(t)} ${yes ? 'marked urgent' : 'is not urgent now'}`,
    yes ? 'marked urgent' : 'not urgent now', (now, was) => on(now, 'set_urgent', { urgent: Boolean(was.urgent) }, true)))
  /** Gives it to somebody, or with null to nobody. Whoever gets it is told, so taking it back is offered only where
   *  that would not tell another. It says that they are told only where an email reaches them (`reached`). */
  const turnOf = useRef(0)
  const giveNow = (tickets: Ticket[], id: string | null, name: string) => {
    const quiet = tickets.every((t) => !t.assigned_to || t.assigned_to === me), told = async () => (id && id !== me && (await reached([id])).size ? ', and told' : '')
    return run(() => each(tickets, (t) => on(t, support ? 'edit' : 'hand_over', support ? { assigned_to: id } : { to: id }), async (t) => (id ? `${named(t)} assigned to ${name}${await told()}` : `${named(t)} is with nobody now`),
      id ? async () => `assigned to ${name}${await told()}` : 'with nobody now', support && quiet ? (now, was) => on(now, 'edit', { assigned_to: was.assigned_to ?? null }, true) : undefined))
  }
  /** Asks first, unless it can be taken back with nobody the wiser: a ticket nobody else has, taken or let go by oneself. */
  async function giveTo(tickets: Ticket[], id: string | null, name: string, anchor: Element | Anchor) {
    const where = at(anchor), others = [...new Set(tickets.map((t) => t.assigned_to).filter((x): x is string => Boolean(x) && x !== me))]
    if (tickets.every((t) => (t.assigned_to ?? null) === id)) return setMenu(null)
    if (!others.length && (id === me || !id)) return void giveNow(tickets, id, name)
    const had = tickets.filter((t) => t.assigned_to).length
    const was = turnOf.current, email = id && id !== me && (await reached([id])).size ? ' and email them' : '', many = tickets.length > 1, them = many ? `${tickets.length} tickets ` : '', from = others.length === 1 ? nameOf(others[0]) : `${others.length} people`, theirs = tickets.filter((t) => t.assigned_to && t.assigned_to !== me).length
    if (was !== turnOf.current) return
    const [title, button] = !id ? [had > 1 ? `Remove the assignee from ${had} tickets?` : 'Remove the assignee?', 'Remove']
      : id === me ? [theirs < tickets.length ? `Take ${them}, ${theirs} of them from ${from}?`.replace(' ,', ',') : `Take ${many ? them : 'it '}from ${from}?`, 'Take It'] : support ? [`Assign ${them}to ${name}${email}?`, 'Assign'] : [`Hand it over to ${name}${email}?`, 'Hand Over']
    setMenu({ kind: 'ask', anchor: where, title, button, fields: [], bad: !id, onDone: () => giveNow(tickets, id, name) })
  }
  /** Support gives a ticket to anyone who handles them; whoever has one may hand it over. */
  async function give(tickets: Ticket[], anchor: Element | Anchor) {
    const where = at(anchor)
    if (support) return setMenu({ kind: 'person', anchor: where, tickets, people: session.people ?? [] })
    if (tickets.length !== 1 || tickets[0]!.assigned_to !== me) return tell('Only support assigns tickets, and whoever has one may hand it over')
    try { setMenu({ kind: 'person', anchor: where, tickets, people: (await detailOf(tickets[0]!.row_id)).handOver ?? [], hands: true }) } catch (err) { tell(failed(err)) }
  }
  const mayGive = (t: Ticket) => support || t.assigned_to === me

  const keptFor = (tickets: Ticket[], what: string): Asking['kept'] => {
    const words = unsentWords(me, TICKET, tickets.map((t) => t.row_id).join()), box = `asks:${what}`
    return { of: () => words?.of(box), keep: (values) => words?.keep(box, values) }
  }

  /** One move: done at once, or after what it asks or has to say first. */
  function make(ticket: Ticket, move: Move, anchor: Element | Anchor) {
    const does = (values: Record<string, string>) => run(async () => {
      const now = await on(ticket, move.act, move.payload(values))
      return { words: `${named(ticket)} is ${statusOf(now).name}${await toldOf([[now, ticket]])}` }
    })
    if (!move.fields.length && !move.note) return void does({})
    setMenu({ kind: 'ask', anchor: at(anchor), title: move.label, note: move.note, fields: move.fields, bad: move.bad, kept: keptFor([ticket], move.label), onDone: does })
  }
  /** Every move this person may make now. The server is asked as the menu opens, so it never offers what is over. */
  async function chooseStatus(ticket: Ticket, anchor: Element | Anchor, known?: Detail) {
    const where = at(anchor)
    try {
      const detail = known ?? await detailOf(ticket.row_id), moves = movesOf(detail, session)
      if (!moves.length) return tell(whyNoMoves(detail, session))
      setMenu({ kind: 'list', anchor: where, label: 'Status', options: moves.map((m) => ({ label: m.label, icon: <StatusIcon kind={m.sign} />, bad: m.bad })), pick: (label) => { setMenu(null); make(detail.ticket, moves.find((m) => m.label === label)!, where) } })
    } catch (err) { tell(failed(err)) }
  }
  /** Dropped on a column of the Board: the move that leads there, if this person may make it. */
  async function place(ticket: Ticket, state: string, title: string, anchor: Anchor) {
    try {
      const detail = await detailOf(ticket.row_id), moves = movesOf(detail, session), fit = moves.filter((m) => m.to === state)
      if (fit.length > 1) choose(title, anchor, fit.map((m) => [m.label, () => make(detail.ticket, m, anchor), { icon: <StatusIcon kind={m.sign} />, bad: m.bad }]))
      else if (fit[0]) make(detail.ticket, fit[0], anchor)
      else tell(moves.length ? `From ${statusOf(ticket).name} this ticket can go to ${[...new Set(moves.map((m) => statusOf({ kind: ticket.kind, ticket_state: m.to ?? '' }).name))].join(', ')}, not to ${title}` : whyNoMoves(detail, session))
    } catch (err) { tell(failed(err)) }
  }

  /** The server tells whoever raised a ticket once it is resolved: not of their own click, not where it ends undone, and
   *  only those an email reaches. Each `[now, was]`. */
  async function toldOf(done: [Ticket, Ticket][]): Promise<string> {
    const owners = [...new Set(done.filter(([now, was]) => now.owner !== me && !isFinished(was) && isFinished(now) && !endsUndone(now.ticket_state)).map(([now]) => now.owner))]
    const all = await reached(owners), names = owners.filter((id) => all.has(id)).map(nameOf)
    return !names.length ? '' : names.length > 2 ? `, and ${names.length} people are told` : `, and ${names.join(' and ')} ${names.length === 1 ? 'is' : 'are'} told`
  }
  async function askMany(tickets: Ticket[], anchor: Element, name: 'resolve' | 'cancel') {
    // Only a type made on the site has rules. A ticket that cannot be read now says so when it is saved.
    const was = turnOf.current, where = at(anchor), ruled = tickets.filter((t) => configuredTypes[t.kind]), note = rulesLeft((await Promise.all(ruled.map((t) => detailOf(t.row_id).catch(() => null)))).filter((d): d is Detail => Boolean(d)))
    if (was !== turnOf.current) return
    setMenu({ kind: 'ask', anchor: where, note, kept: keptFor(tickets, name), title: `${name === 'resolve' ? 'Resolve' : 'Cancel'} ${tickets.length === 1 ? 'Ticket' : `${tickets.length} Tickets`}`, bad: name === 'cancel',
    fields: [{ name: 'reason', label: name === 'resolve' ? 'What was done' : 'Why they are cancelled', type: 'text', required: true }, ...(name === 'resolve' ? [{ name: 'reference', label: support ? 'Where to see it is done' : 'Where to see it is done (optional)', type: 'text', required: support }] : [])],
    onDone: (values) => run(() => each(tickets, async (t) => {
      const done = configuredTypes[t.kind]?.done ?? []
      if (name === 'resolve' && done.length > 1) throw new Error(`${kindLabel(t.kind)} ends as ${done.join(' or ')}: choose on the ticket`)
      return on(t, name, Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())))
    }, async (t, now) => `${named(t)} is ${statusOf(now).name}${await toldOf([[now, t]])}`,
    async (done) => (name === 'cancel' ? 'cancelled' : `resolved${await toldOf(done)}`))) })
  }

  /** Saves words typed in place. If somebody else changed the same words meanwhile, or the save fails, nothing is
   *  written over and nothing typed is lost: it becomes a draft, which the box shows with its choices. */
  async function write(place: Place, was: string, mine: string, words: string): Promise<boolean> {
    let clash: { now: string; who: string } | null = null
    try {
      for (let tries = 1; ; tries++) {
        const d = await detailOf(place.row), now = String((place.column === 'title' ? d.ticket.title : d.details?.original) ?? '')
        if (now.trim() === mine.trim()) break
        if (now.trim() !== was.trim()) { clash = { now, who: place.column === 'title' ? await lastToRename(place.row) : 'Someone' }; break }
        try { await on(d.ticket, 'edit', { [place.column]: mine }, true); break } catch (err) { if (!changedMeanwhile(err) || tries === 4) throw err }
      }
    } catch (err) { setDraft(place, { mine, was, why: failed(err) }); return false }
    setDraft(place, clash && { mine, was, ...clash })
    if (!clash) setSaid({ words })
    await reload()
    return !clash
  }
  /** A short list of things to do, behind one button. */
  const choose = (label: string, anchor: Element | Anchor, all: Doing[], record?: { table: string; row: string }) =>
    setMenu({ kind: 'list', anchor: at(anchor), label, record, options: all.map(([name, , more]) => ({ label: name, ...more })), pick: (name) => { setMenu(null); all.find(([n]) => n === name)![1]() } })
  const ask = (ticket: Ticket, anchor: Element | Anchor, asking: Asking) => setMenu({ kind: 'ask', anchor: at(anchor), kept: keptFor([ticket], asking.title), ...asking })
  const urgency = (tickets: Ticket[], anchor: Element | Anchor) => {
    const now = tickets.length === 1 ? Boolean(tickets[0]!.urgent) : undefined
    choose('Urgency', anchor, [['Urgent', () => void urgent(tickets, true), { icon: <Icon of="urgent" />, on: now === true }], ['Not Urgent', () => void urgent(tickets, false), { icon: <Icon of="notUrgent" />, on: now === false }]])
  }

  const close = useCallback(() => setMenu(null), [])
  /** What a box was opened for is no longer what the page shows or has picked. One still being prepared never opens. */
  const moved = useCallback(() => { turnOf.current++; setMenu(null) }, [])
  // A box belongs to the ticket it was opened on: it never stays over another one. Its words wait for that ticket.
  useEffect(moved, [shows])
  const menus = menu && (menu.kind === 'person' ? <PeopleMenu anchor={menu.anchor} people={menu.people} me={me} now={menu.tickets.length === 1 ? menu.tickets[0]!.assigned_to : null} label={menu.hands ? 'Hand it over to' : 'Find a person'}
    onPick={(p) => void giveTo(menu.tickets, p.row_id, p.full_name, menu.anchor)} onNobody={support && menu.tickets.some((t) => t.assigned_to) ? () => void giveTo(menu.tickets, null, '', menu.anchor) : undefined} onClose={close} />
    : menu.kind === 'ask' ? <AskMenu key={menu.title} {...menu} onClose={close} />
      : menu.record ? <RecordMenu key={menu.record.row} anchor={menu.anchor} label={menu.label} options={menu.options} record={menu.record} onPick={menu.pick} onClose={close} />
      : <ChoiceMenu width={208} key={menu.label} anchor={menu.anchor} label={menu.label} options={menu.options} onPick={menu.pick} onClose={close} />)
  return { said, setSaid, undo, run, on, tell, urgent, urgency, give, giveTo, mayGive, make, chooseStatus, place, askMany, write, drafts, setDraft, choose, ask, moved, menus, attachIcon: <Upload size={15} aria-hidden className="shrink-0 text-ink-subtle" /> }
}
export type Work = ReturnType<typeof useWork>
export const nameOf = (id: unknown) => person(id)
