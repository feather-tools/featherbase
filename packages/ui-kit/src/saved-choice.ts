// #1800: a choice the page remembers for the person looking, on every device: how a list is laid out, a panel's width,
// whether a group is open. Used like useState, with a name and a start value; nothing to declare, and the same in the
// Admin and on any app's page, which it knows by itself:
//
//   const [layout, setLayout] = useSavedChoice('rules.layout', 'List', { valid: ['List', 'Table', 'Tiles'] })
//   const [open, setOpen] = useSavedChoice('notes.open', false)
//   const [width, setWidth] = useSavedChoice('columns.width', 200, { per: table })      // one for each list or record
//
// Only the setter saves. A value from somewhere else, such as the address the page was opened at, is shown by the page
// and never becomes the person's choice:
//
//   const layout = fromTheAddress ?? savedLayout
//
// Every place on a page that uses a name shows the same value. The page draws what this tab last showed at once
// (tab-memory.ts) and the server's answer replaces it; a tab that has seen nothing shows the start value until then,
// and the third thing the hook gives back says whether that is over. Null clears a choice.
//
// Whose it is: the signed-in person's, also while they view as or act as someone (#1673).
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import { PLATFORM_CHOICES, choiceIn, withChoice, type OwnChoices } from 'shared'
import { onPageSignIn, onForget, whosePage, type PlatformCalls } from './platform'
import { recall, remember, signedInPerson } from './tab-memory'

interface Pick { name: string; per?: string; value: unknown }
/** What the tab remembers: the choices as the server last had them, and the picks it has not confirmed yet. */
interface Remembered { choices: OwnChoices; answered: boolean; unsaved: Pick[] }

let drawn = 0
const listeners = new Set<() => void>()
const changed = () => { drawn++; for (const listener of listeners) listener() }
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }
const drawing = () => drawn

/** The platform refused the choice itself (it is too large, say), so sending it again would change nothing. A lapsed
 *  sign-in (401), a page from before an upgrade (409), a busy server and no answer at all are worth another try. */
const refusedForGood = (error: unknown) => [400, 403, 404, 413, 417, 422].includes((error as { status?: number }).status ?? 0)

/** One person's choices in one app, on this page. */
class Choices {
  private choices: OwnChoices = {}
  private unsaved: Pick[] = []
  private answered = false
  /** Whether the page has more than start values to go by, or has learnt that it will not. */
  known: boolean
  /** Everything asked and saved goes in one line, so an answer never overtakes a save, nor one save another. */
  private line: Promise<void> = Promise.resolve()
  private asked?: Promise<void>
  constructor(readonly person: string | undefined, readonly app: string | undefined, private readonly calls: PlatformCalls) {
    const before = person && app ? recall<Remembered>(person, this.part) : undefined
    if (before?.choices && Array.isArray(before.unsaved)) ({ choices: this.choices, answered: this.answered, unsaved: this.unsaved } = before)
    this.known = this.answered || !this.kept
  }
  private get part() { return `choices:${this.app}` }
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
      this.unsaved = [...this.unsaved.filter((each) => each.name !== pick.name || each.per !== pick.per), pick]
      this.keep()
      this.next(() => this.save())
    }
    changed()
  }

  /** Saves what an earlier page could not, then asks for them all; once a page, unless it had no answer. */
  load(): Promise<void> {
    if (!this.kept) return Promise.resolve()
    return this.asked ??= this.next(async () => {
      await this.save()
      if (!this.current) return
      try {
        const answer = await this.calls.get<{ choices: OwnChoices }>(`/api/app_choices/${this.app}`)
        if (!this.current) return
        this.choices = answer.choices
        this.answered = true
        this.keep()
      } catch { this.asked = undefined /* the page goes by what it has, and the next to show a choice asks again */ }
      this.known = true
      changed()
    })
  }

  private next(run: () => Promise<void>): Promise<void> { return this.line = this.line.then(run) }

  private async save(): Promise<void> {
    while (this.unsaved.length && this.current) {
      const pick = this.unsaved[0]!
      try {
        await this.calls.put(`/api/app_choices/${this.app}/${encodeURIComponent(pick.name)}`, { value: pick.value, ...(pick.per === undefined ? {} : { per: pick.per }) })
      } catch (error) { if (!refusedForGood(error)) return }
      if (!this.current) return
      this.choices = withChoice(this.choices, pick.name, pick.value, pick.per)
      // One picked again meanwhile is another pick, and is still to be saved.
      this.unsaved = this.unsaved.filter((each) => each !== pick)
      this.keep()
    }
  }

  private keep(): void {
    if (this.person) remember(this.person, this.part, { choices: this.choices, answered: this.answered, unsaved: this.unsaved } satisfies Remembered)
  }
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
if (typeof window !== 'undefined') window.addEventListener('pageshow', (event) => { if (event.persisted) again() })

const kindOf = (value: unknown) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value)

export interface SavedChoiceOptions<T> {
  /** What the page can show: the values, or a test of one. A kept value that is neither is left aside and the start value
   *  shown. Unsaid, it must be of the start value's kind (text, a number, a list…). */
  valid?: readonly T[] | ((value: unknown) => boolean)
  /** The list or record the choice is for, when each has its own. The newest are kept, within 8 KB together. */
  per?: string
}

/** The value, the setter that saves it (a value, null to clear it, or a function of the value before), and whether the
 *  person's choices are in: false only until a tab that has not seen them has the server's answer. */
export function useSavedChoice<T>(name: string, start: T, { valid, per }: SavedChoiceOptions<T> = {}): [T, (next: T | null | ((now: T) => T | null)) => void, boolean] {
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
