// What the screens work out from the tickets, with no page and no platform, so the unit tests can run it in Node.
// The same choices as Projects' (projects/src/layouts/logic.ts): the two apps are to read as one.
import { configuredTypes, endsUndone, kindLabel, stateLabel } from '../ticket-words.ts'

/** Two separate choices for a list: how it is laid out, and what it is grouped by. */
export type Layout = 'table' | 'board' | 'cards'
export type GroupBy = 'none' | 'status' | 'person' | 'type' | 'raiser' | 'urgent'
export const GROUP_NAMES: Record<GroupBy, string> = { none: 'None', status: 'Status', person: 'Assigned To', type: 'Type', raiser: 'Raised By', urgent: 'Urgency' }

export interface Shown {
  row_id: string; title: string; kind: string; ticket_state: string; owner: string; assigned_to?: string | null
  urgent?: boolean | null; created_at: string; updated_at: string; parent_ticket?: string | null
}

// ---- Statuses. A ticket's state is a word of its type; each is drawn as the Projects status it is most like.
export type Sign = 'Open' | 'Assigned' | 'In Progress' | 'On Hold' | 'Done' | 'Closed' | 'Cancelled'
/** The work under way first, as in Projects' table. The Board goes the way work goes. */
export const SIGN_ORDER: readonly Sign[] = ['In Progress', 'On Hold', 'Assigned', 'Open', 'Done', 'Closed', 'Cancelled']
const FLOW: readonly Sign[] = ['Open', 'On Hold', 'Assigned', 'In Progress', 'Done', 'Closed', 'Cancelled']
export const SIGN_TONE: Record<Sign, 'caution' | 'neutral' | 'positive' | 'negative' | 'opportunity' | 'missing'> = {
  Open: 'caution', Assigned: 'neutral', 'In Progress': 'positive', 'On Hold': 'negative', Done: 'opportunity', Closed: 'missing', Cancelled: 'missing',
}
const BUILT_IN = ['New', 'Needs verification', 'Policy review', 'Awaiting approval', 'Approved', 'In progress', 'On hold', 'Resolved', 'Rejected', 'Cancelled']
/** The statuses the Board always has a column for: those every built-in ticket passes through. */
const PASSED = ['New', 'In progress', 'On hold', 'Resolved']

/** Finished: nobody has anything left to do on it. A configured type says which of its states are. */
export const isFinished = (t: Pick<Shown, 'kind' | 'ticket_state'>) =>
  configuredTypes[t.kind] ? configuredTypes[t.kind]!.done.includes(t.ticket_state) : ['Resolved', 'Rejected', 'Cancelled'].includes(t.ticket_state)
export function signOf(t: Pick<Shown, 'kind' | 'ticket_state'>): Sign {
  const words = t.ticket_state.toLowerCase()
  if (endsUndone(words)) return 'Cancelled'
  if (isFinished(t)) return /clos|archiv/.test(words) ? 'Closed' : 'Done'
  if (/need|await|wait|review|question|hold|pending|block/.test(words)) return 'On Hold'
  if (/approv|assign|accept|ready/.test(words)) return 'Assigned'
  if (/progress|active|doing|start|working|fix/.test(words)) return 'In Progress'
  return 'Open'
}
export interface Status { key: string; name: string; sign: Sign }
export const statusOf = (t: Pick<Shown, 'kind' | 'ticket_state'>): Status => ({ key: t.ticket_state, name: stateLabel(t.ticket_state), sign: signOf(t) })

/** Urgent only means something while there is work left. */
export const isUrgent = (t: Shown) => Boolean(t.urgent) && !isFinished(t)
/** Urgent ones on top, the rest in the order they came. Done once, for every list. */
export const urgentFirst = <T extends Shown>(tickets: T[]) => [...tickets.filter(isUrgent), ...tickets.filter((t) => !isUrgent(t))]
/** A sub-ticket is reached through its parent. It stands in a list by itself only where it is somebody's work, or searched for. */
export const onItsOwn = (t: Shown) => !t.parent_ticket

// ---- Sorting the table
export type SortBy = 'title' | 'type' | 'raiser' | 'person' | 'status' | 'updated_at'
export interface Sort { field: SortBy; dir: 'asc' | 'desc' }
/** A click on a heading: its first way round, then the other, then the list's own order. Dates start with the newest. */
export function nextSort(sort: Sort | undefined, field: SortBy): Sort | undefined {
  const first = field === 'updated_at' ? 'desc' : 'asc'
  if (sort?.field !== field) return { field, dir: first }
  return sort.dir === first ? { field, dir: first === 'asc' ? 'desc' : 'asc' } : undefined
}
/** `nameOf`: a person's name. Nothing there comes last, whichever way round. Alike ones keep their order. */
export function sortTickets<T extends Shown>(tickets: T[], sort: Sort | undefined, nameOf: (id: string) => string): T[] {
  if (!sort) return tickets
  const at = (t: T) => ({ title: () => t.title, type: () => kindLabel(t.kind), raiser: () => nameOf(t.owner), person: () => (t.assigned_to ? nameOf(t.assigned_to) : ''),
    status: () => String(SIGN_ORDER.indexOf(signOf(t))), updated_at: () => t.updated_at })[sort.field]()
  return tickets.map((ticket) => ({ ticket, key: at(ticket) })).sort((a, b) =>
    (a.key && b.key ? a.key.localeCompare(b.key, 'en', { numeric: true, sensitivity: 'base' }) * (sort.dir === 'asc' ? 1 : -1) : Number(!a.key) - Number(!b.key))).map((x) => x.ticket)
}
const day = (at: Date, options: Intl.DateTimeFormatOptions) => at.toLocaleString('en-GB', { timeZone: 'Asia/Kolkata', ...options })
/** When something changed, in as few words as say it: the time today, else the day. */
export function when(iso: string, now = new Date()): string {
  const at = new Date(iso), whole = { day: 'numeric', month: 'short', year: 'numeric' } as const
  if (day(at, whole) === day(now, whole)) return day(at, { hour: 'numeric', minute: '2-digit', hour12: true })
  return day(at, day(at, { year: 'numeric' }) === day(now, { year: 'numeric' }) ? { day: 'numeric', month: 'short' } : whole)
}
/** How long a ticket has been open, once that is a day or more. */
export function openFor(t: Shown, now = new Date()): string | null {
  const days = Math.floor((now.getTime() - new Date(t.created_at).getTime()) / 86400000)
  return isFinished(t) || days < 1 ? null : `open ${days} ${days === 1 ? 'day' : 'days'}`
}

// ---- The lists
export type List = 'all' | 'mine' | 'urgent' | 'raised' | 'nobody'
const finishedLast = <T extends Shown>(tickets: T[]) => [...tickets.filter((t) => !isFinished(t)), ...tickets.filter(isFinished)]
const lately = <T extends Shown>(tickets: T[]) => tickets.filter(isFinished).sort((a, b) => b.updated_at.localeCompare(a.updated_at))
/** What is left for one person: urgent, then what is under way, then the rest. */
export function mineOf<T extends Shown>(tickets: T[], me: string): T[] {
  const own = tickets.filter((t) => t.assigned_to === me && !isFinished(t)), started = (t: T) => signOf(t) === 'In Progress'
  return urgentFirst([...own.filter(started), ...own.filter((t) => !started(t))])
}
/** Everyone's urgent work: what nobody has taken comes first. */
export function urgentOf<T extends Shown>(tickets: T[]): T[] {
  const all = tickets.filter(isUrgent)
  return [...all.filter((t) => !t.assigned_to), ...all.filter((t) => t.assigned_to)]
}
/** `pick`: what the list is about; `left`: what has just left it, which stays in sight under `after`; `count`: what the
 *  sidebar says is left. */
interface Listed {
  title: string; empty: string; body: string; after?: string
  pick: <T extends Shown>(tickets: T[], me: string) => T[]; left?: <T extends Shown>(tickets: T[], me: string) => T[]
}
export const LISTS: Record<List, Listed> = {
  all: { title: 'All Tickets', empty: 'No tickets yet', body: 'Raise the first one above.', pick: (tickets) => tickets.filter(onItsOwn) },
  mine: { title: 'My Tickets', empty: 'Nothing to do', body: 'Tickets assigned to you appear here until they are done.', after: 'Finished', pick: mineOf, left: (tickets, me) => lately(tickets.filter((t) => t.assigned_to === me)) },
  urgent: { title: 'Urgent', empty: 'Nothing is urgent', body: 'Tickets marked urgent appear here until they are done.', after: 'Finished', pick: (tickets) => urgentOf(tickets), left: (tickets) => lately(tickets.filter((t) => t.urgent)) },
  raised: { title: 'Raised By Me', empty: 'You have not raised a ticket yet', body: 'Say what you need in the box above.', pick: (tickets, me) => tickets.filter((t) => t.owner === me && onItsOwn(t)) },
  nobody: { title: 'Nobody Yet', empty: 'Every ticket has somebody', body: 'Tickets that nobody is assigned to appear here.', pick: (tickets) => tickets.filter((t) => !t.assigned_to && !isFinished(t)) },
}
export const isList = (x: string): x is List => x in LISTS
export const ofType = <T extends Shown>(tickets: T[], kind: string) => tickets.filter((t) => t.kind === kind && onItsOwn(t))
export const leftIn = (tickets: Shown[]) => tickets.filter((t) => !isFinished(t)).length

/** What each list can be grouped by; the first is what it starts with. */
export const GROUPS: Record<List | 'type', GroupBy[]> = {
  all: ['status', 'person', 'type', 'raiser', 'urgent', 'none'], mine: ['none', 'status', 'type', 'raiser', 'urgent'], urgent: ['none', 'status', 'person', 'type', 'raiser'],
  raised: ['status', 'person', 'type', 'urgent', 'none'], nobody: ['none', 'status', 'type', 'raiser', 'urgent'], type: ['status', 'person', 'raiser', 'urgent', 'none'],
}
export interface Shape { layout: Layout; group: GroupBy }
/** How a list shows: as asked, else as it was last left, else as it starts. A Board always has columns, so it has no None. */
export function shapeOf(list: List | 'type', asked: Partial<Shape>, kept?: Partial<Shape>): Shape {
  const layout = asked.layout ?? kept?.layout ?? 'table'
  const may = GROUPS[list], group = [asked.group, kept?.group, may[0]].find((g): g is GroupBy => Boolean(g) && may.includes(g!))!
  return { layout, group: layout === 'board' && group === 'none' ? 'status' : group }
}

/** One group of tickets: a band in the table, a column on the Board. `value`: what its tickets have. */
export interface Band<T> { key: string; title: string; value: string | boolean | null; status?: Status; tickets: T[] }
const place = (list: string[], state: string) => { const at = list.indexOf(state); return at < 0 ? list.length : at }
/** The statuses these tickets have, and on a Board those they would pass through, in the order they are shown. */
export function statusesOf(tickets: Shown[], board: boolean, kind?: string): Status[] {
  const type = kind ? configuredTypes[kind] : undefined, seen = new Map<string, Status>()
  if (board) for (const state of type ? type.states : kind === 'access' ? BUILT_IN.filter((s) => !['In progress', 'On hold', 'Policy review'].includes(s) && s !== 'New') : PASSED) seen.set(state, statusOf({ kind: kind ?? 'generic', ticket_state: state }))
  for (const t of tickets) if (!seen.has(t.ticket_state)) seen.set(t.ticket_state, statusOf(t))
  const order = board ? FLOW : SIGN_ORDER, own = type ? type.states : BUILT_IN
  // A type's own Board goes the way the type itself lists its states.
  if (board && type) return [...seen.values()].sort((a, b) => place(own, a.key) - place(own, b.key))
  return [...seen.values()].sort((a, b) => order.indexOf(a.sign) - order.indexOf(b.sign) || place(own, a.key) - place(own, b.key) || a.name.localeCompare(b.name))
}
/** The tickets of a list in its groups. `now`: what the list is about; `after`: what has just left it. The finished ones
 *  come last in each. `people`: everyone a Board by person has a column for. */
export function bandsOf<T extends Shown>(now: T[], { after = [], shape, nameOf, people = [], kind, afterTitle }: {
  after?: T[]; shape: Shape; nameOf: (id: string) => string; people?: string[]; kind?: string; afterTitle?: string
}): Band<T>[] {
  const board = shape.layout === 'board', all = [...now, ...after]
  if (shape.group === 'none') {
    const open = now.filter((t) => !isFinished(t)), rest = [...now.filter(isFinished), ...after]
    return [{ key: 'now', title: '', value: null, tickets: open }, ...(rest.length ? [{ key: 'after', title: afterTitle ?? 'Finished', value: null, tickets: rest }] : [])]
  }
  const made: Omit<Band<T>, 'tickets'>[] = [], fits = new Map<string, (t: T) => boolean>()
  const add = (band: Omit<Band<T>, 'tickets'>, fit: (t: T) => boolean) => { made.push(band); fits.set(band.key, fit) }
  const named = (ids: (string | null | undefined)[], name: (id: string) => string) => [...new Set(ids.filter((id): id is string => Boolean(id)))]
    .map((id) => [id, name(id)] as const).sort((a, b) => a[1].localeCompare(b[1], 'en', { sensitivity: 'base' }))
  if (shape.group === 'status') for (const s of statusesOf(all, board, kind)) add({ key: `status:${s.key}`, title: s.name, value: s.key, status: s }, (t) => t.ticket_state === s.key)
  else if (shape.group === 'person') {
    for (const [id, name] of named([...all.map((t) => t.assigned_to), ...(board ? people : [])], nameOf)) add({ key: `person:${id}`, title: name, value: id }, (t) => t.assigned_to === id)
    add({ key: 'person:', title: 'Nobody Yet', value: null }, (t) => !t.assigned_to)
  } else if (shape.group === 'type') for (const [id, name] of named(all.map((t) => t.kind), kindLabel)) add({ key: `type:${id}`, title: name, value: id }, (t) => t.kind === id)
  else if (shape.group === 'raiser') for (const [id, name] of named(all.map((t) => t.owner), nameOf)) add({ key: `raiser:${id}`, title: name, value: id }, (t) => t.owner === id)
  else {
    add({ key: 'urgent:yes', title: 'Urgent', value: true }, (t) => Boolean(t.urgent))
    add({ key: 'urgent:no', title: 'Not Urgent', value: false }, (t) => !t.urgent)
  }
  return made.map((band) => ({ ...band, tickets: finishedLast(all.filter(fits.get(band.key)!)) })).filter((band) => band.tickets.length || (board && shape.group !== 'type' && shape.group !== 'raiser'))
}

/** The ticket to open once the open one has left the list: the one after it, else the one before. */
export function nextOpen(before: string[], now: string[], open: string | null): string | null {
  if (open && now.includes(open)) return open
  const at = open ? before.indexOf(open) : -1
  if (at < 0) return now[0] ?? null
  return before.slice(at + 1).find((id) => now.includes(id)) ?? before.slice(0, at).reverse().find((id) => now.includes(id)) ?? now[0] ?? null
}
/** Search in a list: every word typed is somewhere in the ticket's number, title, people or type. */
export function found(words: string, ...said: (string | null | undefined)[]): boolean {
  const all = said.filter(Boolean).join(' ').toLowerCase()
  return words.toLowerCase().split(/\s+/).every((word) => all.includes(word))
}
/** The arrow keys: the ticket above or below, stopping at the ends. */
export const stepFrom = (ids: string[], open: string | null, by: 1 | -1): string | null =>
  ids[Math.max(0, Math.min(ids.length - 1, (open ? ids.indexOf(open) : -1) + by))] ?? null
/** Two clicks on the same thing close together. The first one redraws the row, so the browser's own double-click misses it. */
export function twice(last: { id: string; at: number }, id: string, at: number): boolean {
  const yes = last.id === id && at - last.at < 450
  last.id = yes ? '' : id; last.at = at
  return yes
}
/** What was done to many: how many went through, and why the rest did not. */
export function saidOfMany(done: number, words: string, refused: string[]): string {
  const said = done ? `${done} ${done === 1 ? 'ticket' : 'tickets'} ${words}` : 'Nothing was changed'
  return refused.length ? `${said}. ${refused.length} not: ${[...new Set(refused)].join('; ')}` : said
}

// ---- The page's address
/** `type`: the type listed. A link to a ticket alone says only `ticket` ('ticket'); App finds its list. `layout` and
 *  `group` are null unless the address says them. */
export interface Route { screen: List | 'type' | 'ticket'; type: string | null; layout: Layout | null; group: GroupBy | null; ticket: string | null; full: boolean }
export function readRoute(search: string, hash = ''): Route {
  const q = new URLSearchParams(search), ticket = q.get('ticket'), view = q.get('view'), by = q.get('group')
  // Links from before the one page: #view=assigned&type=access.
  const was = new URLSearchParams(hash.replace(/^#/, '')), old = ({ mine: 'raised', assigned: 'mine' } as Record<string, List | undefined>)[was.get('view') ?? '']
  const type = q.get('type') ?? (was.get('type') || null), list = (Object.keys(LISTS) as List[]).find((l) => q.has(l)) ?? old
  const screen = type ? 'type' : list ?? (ticket ? 'ticket' : 'all')
  return { screen, type: screen === 'type' ? type : null, ticket, full: screen === 'ticket' || (Boolean(ticket) && q.has('full')),
    layout: view === 'board' || view === 'table' || view === 'cards' ? view : null, group: by && by in GROUP_NAMES ? by as GroupBy : null }
}
export function addressOf({ screen, type, layout, group, ticket, full }: Route): string {
  const words = new URLSearchParams({ ...(type ? { type } : {}), ...(layout ? { view: layout } : {}), ...(group ? { group } : {}), ...(ticket ? { ticket } : {}) }).toString()
  return `?${[isList(screen) ? screen : '', words, full && ticket && screen !== 'ticket' ? 'full' : ''].filter(Boolean).join('&')}`
}
/** What else the address holds, word for word: the platform keeps its own there too, such as a record open beside the
 *  page. Its names are the platform's to change, so this only knows ours. */
export function othersIn(search: string): string[] {
  const own = [...Object.keys(LISTS), 'type', 'view', 'group', 'ticket', 'full']
  return search.replace(/^\?/, '').split('&').filter((piece) => piece && ![...new URLSearchParams(piece).keys()].some((key) => own.includes(key)))
}
/** Of the name people know somebody by: a Full Name in brackets after it (Asha (Ashalatha Menon)) has none. */
export const initials = (name: string) => name.replace(/\s*\(.*/, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')
