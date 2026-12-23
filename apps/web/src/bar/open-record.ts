import { ADDRESS_CHANGE_EVENT, openRecordIn, withOpenRecord, withoutOpenRecord, type OpenRecord } from 'shared'
import { onHistoryWrite } from '../lib/bar-address'

// #1744: the record open inside an app, kept in the app's own page address (shared's open-record.ts) and in the
// browser's history. The address says which record; each record opened is one step of the history, marked with how the
// person got there, so the pane can go back one record at a time and close in one go. The app's own writes to its
// address keep the pane where it only rewrites the page it is on, and close it where it moves to another.

export type Step = Pick<OpenRecord, 'table' | 'row'>
interface Mark {
  /** The records opened one from another, this one last. */
  trail: Step[]
  /** How many steps of the history lie between this one and the page it was opened from. */
  steps: number
  /** The page's address before any record was opened. */
  from: string
  /** Opened by its address (a copied link), so there is no page to go back to in the history. */
  arrived?: true
}
export interface ShownRecord extends Step {
  full: boolean
  /** The record it was opened from, when it was opened from one. */
  previous?: Step
}
export interface OpenRecordState {
  shown: ShownRecord | null
  /** Leaving unsaved changes waits for the person's answer. */
  asking: boolean
}

const MARK = 'featherbaseOpenRecord'
const here = () => window.location.pathname + window.location.search + window.location.hash
const page = () => withoutOpenRecord(here())
const same = (a: Step, b: Step) => a.table === b.table && a.row === b.row
const stateNow = (): Record<string, unknown> => {
  const state: unknown = window.history.state
  return state !== null && typeof state === 'object' ? { ...state } : {}
}
const markNow = () => stateNow()[MARK] as Mark | undefined

export function followOpenRecord() {
  let state: OpenRecordState = { shown: null, asking: false }
  let mark: Mark | undefined
  let unsaved = false
  let go: (() => void) | undefined
  let writing = false
  let path = window.location.pathname
  // The address as last looked at, and the record a move just closed.
  let seen = here()
  let closed: Step | null = null
  const heard = new Set<() => void>()
  const set = (next: OpenRecordState) => { state = next; for (const hear of heard) hear() }

  /** Writes one step of the history; the app's own state on it is kept. */
  function write(method: 'pushState' | 'replaceState', address: string, next: Mark | undefined) {
    const { [MARK]: _, ...apps } = stateNow()
    writing = true
    try { window.history[method](next ? { ...apps, [MARK]: next } : Object.keys(apps).length ? apps : null, '', address) } finally { writing = false }
    read()
  }

  /** Shows what the address says now. */
  function read() {
    path = window.location.pathname
    seen = here()
    const open = openRecordIn(window.location.search)
    mark = open ? markNow() : undefined
    set({ asking: false, shown: open && { table: open.table, row: open.row, full: open.full === true, previous: mark?.trail.at(-2) } })
  }

  /** The record shown stays open on whatever step of the history this now is. */
  const keep = (next: Mark | undefined) => write('replaceState', withOpenRecord(here(), state.shown!), next ?? arrival(state.shown!))
  const arrival = ({ table, row }: Step): Mark => ({ trail: [{ table, row }], steps: 0, from: page(), arrived: true })
  const strip = () => write('replaceState', page(), undefined)

  /** Unsaved changes ask before they are lost. */
  function guarded(move: () => void) {
    if (!unsaved) return move()
    go = move
    set({ ...state, asking: true })
  }

  function moved() {
    const open = openRecordIn(window.location.search)
    if (unsaved && state.shown) {
      if (open && same(open, state.shown) && markNow()) return read()
      return guarded(settle)
    }
    settle()
  }
  /** After the browser moved: a step of the app's own that merely carried the record along (a link to "#view=…") closes it. */
  const settle = () => (openRecordIn(window.location.search) && !markNow() ? strip() : read())

  /** Before the app writes its address: the browser may have moved and not said so yet (the app can redraw between two
   *  of the browser's own listeners), and that move comes first. */
  function writes() {
    closed = null
    if (writing || state.asking || !state.shown || here() === seen) return
    const { shown } = state
    moved()
    if (!state.shown) closed = shown
  }

  /** After the app wrote its own address. */
  function written(method: 'pushState' | 'replaceState') {
    // While the person is asked, the app may still be answering the move; what they say settles the address.
    if (writing || state.asking) return
    const open = openRecordIn(window.location.search)
    const { shown } = state
    // The address it wrote was made before the move closed the record.
    if (open && closed && same(open, closed)) return strip()
    if (open && !(shown && same(open, shown)))
      // The app followed the link to a record itself.
      return write('replaceState', here(), method === 'replaceState' ? arrival(open)
        : { ...arrival(open), steps: (mark?.steps ?? 0) + 1, from: mark?.from ?? page(), arrived: mark?.arrived })
    if (!shown) return
    if (method === 'replaceState' && window.location.pathname === path) return keep(mark)
    if (unsaved) return keep(undefined)
    if (open) strip()
    else read()
  }

  if (openRecordIn(window.location.search) && !markNow()) write('replaceState', here(), arrival(openRecordIn(window.location.search)!))
  else read()
  const unhear = onHistoryWrite((method) => { written(method); queueMicrotask(() => window.dispatchEvent(new Event(ADDRESS_CHANGE_EVENT))) }, writes)
  // Before the app's own listeners, which may write the address in answer to the same move.
  window.addEventListener('popstate', moved, true)
  window.addEventListener('hashchange', moved, true)

  const store = {
    get: () => state,
    subscribe(hear: () => void) { heard.add(hear); return () => { heard.delete(hear) } },
    /** Opens the record an address names, when the address is this page with a record open in it; false for any other. */
    follow(address: string, inside = false): boolean {
      const url = new URL(address, window.location.href)
      const open = openRecordIn(url.search)
      if (!open || url.origin !== window.location.origin || withoutOpenRecord(url.pathname + url.search + url.hash) !== page()) return false
      const { shown } = state
      if (shown && same(open, shown)) return true
      guarded(() => {
        const step = { table: open.table, row: open.row }
        write('pushState', withOpenRecord(page(), { ...step, full: open.full || (inside && shown?.full) }), {
          trail: inside && mark ? [...mark.trail, step] : [step],
          steps: (mark?.steps ?? 0) + 1,
          from: mark?.from ?? page(),
          arrived: mark?.arrived,
        })
      })
      return true
    },
    /** To the record this one was opened from, else to the app's page. */
    back() { if (mark && mark.trail.length > 1) guarded(() => window.history.back()); else store.close() },
    close() {
      guarded(() => {
        if (mark && !mark.arrived && mark.steps > 0 && mark.from === page()) window.history.go(-mark.steps)
        else strip()
      })
    },
    /** A move of the app's page: unsaved changes ask first, and the record closes with the page it was opened from. */
    leaving: guarded,
    /** The record takes the app's whole page. */
    fill() { if (state.shown) write('replaceState', withOpenRecord(here(), { ...state.shown, full: true }), mark) },
    /** Whether the record shown holds changes nobody saved. */
    holdsChanges(yes: boolean) { unsaved = yes },
    /** Keeps the changes: the record stays, wherever the browser had gone. */
    stay() {
      go = undefined
      const { shown } = state
      const open = openRecordIn(window.location.search)
      const stood = markNow()
      if (!shown || (open && same(open, shown) && stood)) return read()
      // The browser had gone back or on to a step of the way here: the record is a step on from it again, so that step
      // is still there to go back to.
      if (mark && !mark.arrived && (stood || (!open && page() === mark.from)))
        return write('pushState', withOpenRecord(page(), shown), { ...mark, steps: (stood?.steps ?? 0) + 1 })
      keep(undefined)
    },
    leave() {
      const move = go
      go = undefined
      unsaved = false
      set({ ...state, asking: false })
      move?.()
    },
    stop() {
      unhear()
      window.removeEventListener('popstate', moved, true)
      window.removeEventListener('hashchange', moved, true)
    },
  }
  return store
}
export type OpenRecords = ReturnType<typeof followOpenRecord>
