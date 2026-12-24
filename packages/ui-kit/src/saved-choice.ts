// #1800: a choice the page remembers for the person looking, on every device: how a list is laid out, a panel's width,
// whether a group is open. Used like useState, with a name and a start value; nothing to declare, and the same in the
// Admin and on any app's page, which it knows by itself:
//
//   const LAYOUTS = ['List', 'Table', 'Tiles'] as const                 // then any other value does not compile
//   const [layout, setLayout] = useSavedChoice('rules.layout', 'List', { valid: LAYOUTS })
//   const [open, setOpen] = useSavedChoice('notes.open', false)
//   const [width, setWidth] = useSavedChoice('columns.width', 200, { per: table })      // one for each list or record
//
// Only the setter saves. A value from somewhere else, such as the address the page was opened at, is shown by the page
// and never becomes the person's choice:
//
//   const layout = fromTheAddress ?? savedLayout
//
// Every place on a page that uses a name shows the same value. The page draws what this browser last had at
// once (tab-memory.ts) and the server's answer replaces it; a browser that has seen nothing shows the start value until
// then, and the third thing the hook gives back says whether that is over. Null clears a choice.
//
// A choice is sent when it has come to rest, so a panel may be dragged with it, or at once when the page is left. What
// could not be sent waits in this tab.
//
// Whose it is: the signed-in person's, also while they view as or act as someone (#1673).
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { PLATFORM_CHOICES, choiceIn, withChoice, type OwnChoices } from 'shared'
import { onPageSignIn, onForget, whosePage, type PlatformCalls } from './platform'
import { recall, remember, signedInPerson } from './tab-memory'

interface Pick { name: string; per?: string; value: unknown }
let drawn = 0
const listeners = new Set<() => void>()
const changed = () => { drawn++; for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const drawing = () => drawn

const sameChoice = (a: Pick, b: Pick) => a.name === b.name && a.per === b.per

/** The platform refused the choice itself (it is too large, say), so sending it again would change nothing. A lapsed
 *  sign-in (401), a page from before an upgrade (409), a busy server and no answer at all are worth another try. */
const refusedForGood = (error: unknown) => [400, 403, 404, 413, 417, 422].includes((error as { status?: number }).status ?? 0)

const REST_MS = 300
/** The choices whose refusal the console has named. */
const named = new Set<string>()

/** One person's choices in one app, on this page. */
class Choices {
  /** As the server last had them: remembered for the whole browser, so a new tab draws them at once. */
  private choices: OwnChoices = {}
  /** What the server has not confirmed: remembered in this tab alone, so that no other tab writes over it. */
  private unsaved: Pick[] = []
  private readonly sending = new Set<Pick>()
  /** Whether the page has more than start values to go by, or has learnt that it will not. */
  known: boolean
  /** Everything asked and saved goes in one line, so an answer never overtakes a save, nor one save another. */
  private line: Promise<unknown> = Promise.resolve()
  private asked?: Promise<unknown>
  /** The question to the server while it is open. */
  private asking?: Promise<{ choices: OwnChoices }>
  private rest?: ReturnType<typeof setTimeout>
  constructor(readonly person: string | undefined, readonly app: string | undefined, private readonly calls: PlatformCalls) {
    const before = person && app ? recall<OwnChoices>(person, this.part, 'browser') : undefined
    if (before) this.choices = before
    const waiting = person && app ? recall<Pick[]>(person, this.waiting) : undefined
    if (Array.isArray(waiting)) this.unsaved = waiting
    this.known = before !== undefined || !this.kept
  }
  private get part() { return `choices:${this.app}` }
  private get waiting() { return `unsaved:${this.app}` }
  /** On a page of no app, or a platform page nobody is signed in to, a choice is the page's own state. */
  private get kept() { return this.app !== undefined && (this.app !== PLATFORM_CHOICES || this.person !== undefined) }
  /** Someone else may have signed in, or the page may have been left and brought back: then another took its place. */
  private get current() { return open === this && signedInPerson() === this.person }

  at(name: string, per?: string): unknown {
    const pick = this.unsaved.find((each) => each.name === name && each.per === per)
    return pick ? pick.value ?? undefined : choiceIn(this.choices, name, per)
  }

  pick(pick: Pick): void {
    if (!this.kept) this.choices = withChoice(this.choices, pick.name, pick.value, pick.per)
    else {
      this.unsaved = [...this.unsaved.filter((each) => !sameChoice(each, pick)), pick]
      this.keepWaiting()
      clearTimeout(this.rest)
      this.rest = setTimeout(() => this.saveSoon(), REST_MS)
    }
    changed()
  }

  /** Saves what an earlier page could not, then asks for them all; once a page, unless it had no answer. */
  load(): Promise<unknown> {
    if (!this.kept) return Promise.resolve()
    return this.asked ??= this.next(async () => {
      await this.save()
      if (!this.current) return
      try {
        const answer = await (this.asking = this.calls.get(`/api/app_choices/${this.app}`))
        if (!this.current) return
        this.choices = answer.choices
        if (this.person) remember(this.person, this.part, this.choices, 'browser')
      } catch { this.asked = undefined /* the page goes by what it has, and the next to show a choice asks again */ }
      this.asking = undefined
      this.known = true
      changed()
    })
  }

  private next(run: () => Promise<unknown>): Promise<unknown> { return this.line = this.line.then(run) }

  /** Sends all that waits, in its turn. */
  saveSoon(): void {
    clearTimeout(this.rest)
    if (this.unsaved.length) void this.next(() => this.save())
  }

  /** The page is hidden or left, and may not get another turn: sends all that waits now. */
  saveNow(): void {
    clearTimeout(this.rest)
    if (!this.current) return
    // The same choice may be on its way with an older value, which must not arrive last: then this one waits its turn.
    const [later, now] = [this.unsaved.filter((pick) => [...this.sending].some((sent) => sameChoice(sent, pick))), this.unsaved]
    const sent = Promise.all(now.filter((pick) => !later.includes(pick)).map((pick) => this.send(pick)))
    void this.next(async () => { await sent; if (later.length) await this.save() })
  }

  /** One after another. One that fails holds up none of the others; one picked again meanwhile waits to come to rest. */
  private async save(): Promise<void> {
    for (const pick of [...this.unsaved]) if (this.unsaved.includes(pick) && !this.sending.has(pick) && this.current) await this.send(pick)
  }

  private async send(pick: Pick): Promise<void> {
    this.sending.add(pick)
    let refusal: Error | undefined
    try {
      await this.calls.put(`/api/app_choices/${this.app}/${encodeURIComponent(pick.name)}`, { value: pick.value, ...(pick.per === undefined ? {} : { per: pick.per }) }, { keepalive: true })
    } catch (error) {
      if (!refusedForGood(error)) return
      refusal = error as Error
    } finally {
      // An answer from before this save may still be on its way, and must not be the last word.
      await this.asking?.catch(() => {})
      this.sending.delete(pick)
    }
    if (refusal && !named.has(pick.name)) {
      named.add(pick.name)
      console.warn(`The choice "${pick.name}" was not saved: ${refusal.message}`)
    }
    if (!this.current) return
    this.choices = withChoice(this.choices, pick.name, pick.value, pick.per)
    // One picked again meanwhile is another pick, and is still to be saved.
    this.unsaved = this.unsaved.filter((each) => each !== pick)
    this.keepWaiting()
    // Another tab may have saved others since. Before the first answer, or refused, it is not what the server has.
    const seen = this.person && !refusal ? recall<OwnChoices>(this.person, this.part, 'browser') : undefined
    if (this.person && seen) remember(this.person, this.part, withChoice(seen, pick.name, pick.value, pick.per), 'browser')
  }

  private keepWaiting(): void { if (this.person) remember(this.person, this.waiting, this.unsaved) }
}

let open: Choices | undefined
/** The choices of whoever is signed in now, in the app whose page this is. */
function here(): Choices {
  const { calls, app } = whosePage()
  const person = signedInPerson()
  if (!open || open.person !== person || open.app !== app) open = new Choices(person, app, calls)
  return open
}
const again = () => { open = undefined; changed() }
onForget(again)
// How the page signs in is said as its own script starts: ask then, so the answer is often there before what shows it.
onPageSignIn((served) => { again(); if (served) void here().load() })
// The browser may bring back a page as it was left, with choices from before those made since.
if (typeof window !== 'undefined') {
  window.addEventListener('pageshow', (event) => { if (event.persisted) again() })
  window.addEventListener('pagehide', () => open?.saveNow())
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') open?.saveNow() })
  window.addEventListener('online', () => open?.saveSoon())
}

const kindOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

export interface SavedChoiceOptions<T> {
  /** What the page can show: the values, or a test of one. A kept value that is neither is left aside and the start value
   *  shown. Unsaid, it must be of the start value's kind (text, a number, a list…). */
  valid?: readonly T[] | ((value: unknown) => boolean)
  /** The list or record the choice is for, when each has its own. For small values: they share 8 KB, and the ones saved
   *  longest ago make room. */
  per?: string
}

export type SavedChoice<T> = [value: T, set: (next: T | null | ((now: T) => T | null)) => void, known: boolean]

/** The value, the setter that saves it (a value, null to clear it, or a function of the value before), and whether the
 *  person's choices are in: false only until a browser that has not seen them has the server's answer. */
export function useSavedChoice<const T>(name: string, start: NoInfer<T>, options: { valid: readonly T[]; per?: string }): SavedChoice<T>
export function useSavedChoice<T>(name: string, start: T, options?: SavedChoiceOptions<T> & { valid?: (value: unknown) => boolean }): SavedChoice<T>
export function useSavedChoice<T>(name: string, start: T, { valid, per }: SavedChoiceOptions<T> = {}): SavedChoice<T> {
  useSyncExternalStore(subscribe, drawing, drawing)
  const choices = here()
  useEffect(() => { void choices.load() }, [choices])
  const shown = (): T => {
    const kept = here().at(name, per)
    if (kept === undefined || kept === null) return start
    const known = Array.isArray(valid) ? valid.includes(kept as T)
      : typeof valid === 'function' ? valid(kept)
      : start === null || start === undefined || kindOf(kept) === kindOf(start)
    return known ? (kept as T) : start
  }
  // The start value and what is valid may arrive after the page: the newest are gone by.
  const latest = useRef(shown)
  latest.current = shown
  const set = useCallback((next: T | null | ((now: T) => T | null)) => {
    const value = typeof next === 'function' ? (next as (now: T) => T | null)(latest.current()) : next
    here().pick({ name, value: value ?? null, ...(per === undefined ? {} : { per }) })
  }, [name, per])
  return [shown(), set, choices.known]
}
