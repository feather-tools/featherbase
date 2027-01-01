// #1963: the parts of a piece of work, on its open record: a task's steps, a ticket's sub-tickets. As quick as a checklist,
// and each is a record of its own, so what the app says after it (a person, a comment) can be there when it is needed.
import { useEffect, useRef, useState, useSyncExternalStore, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from './Button'
import { cx } from './cx'
import { inputClasses } from './Field'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { RecordLink } from './RecordLink'
import { RoundTick } from './RoundTick'
import { useToastIfAny } from './Toast'

export interface Step { id: string; name: string; done: boolean; /** Whether the viewer may open it; missing means yes. */ canOpen?: boolean }

/** Several lines, as pasted from a mail or a document: one step each, without the bullet, number or tick box before it. */
export const stepLines = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(/^\s*(?:(?:[-*•–]|\d{1,3}[.)])\s+)?(?:\[[ xX]?\]\s*)?/, '').trim()).filter(Boolean)

interface StepsProps<S extends Step> {
  /** The record these are the steps of. What is typed or pressed for one record is saved to it, and never shows on another. */
  of: string
  /** The Table the steps are records of. */
  table: string
  /** In their order. */
  steps: S[]
  label?: string
  /** What one is called, in "Add a step". */
  noun?: string
  /** Without it nothing can be ticked. `done`: what the person pressed, which is what to save, whatever the step is by
   *  then. It resolves once the page has the new state. */
  onTick?: (step: S, done: boolean) => Promise<unknown> | void
  /** Adds them, in this order: all of them or none, since what is refused is offered again whole. Resolves to whether
   *  they were added; what it throws is said under the box, and the words stay. */
  onAdd?: (names: string[]) => Promise<boolean | void>
  /** Opens one in place, on a page that can; otherwise its link does. */
  onOpen?: (step: S) => void
  /** What the app says after a step's name. */
  after?: (step: S) => ReactNode
  /** Beside the heading: what can be done with all of them. */
  menu?: ReactNode
  maxLength?: number
}

/** What is on its way for one record's steps. It outlives the list on the page: a record left while it saves is still
 *  saved, the browser still asks before it is closed, and it shows as it will be when the person comes back to it. */
interface Waiting {
  adding: string[][]
  /** What was pressed for a step. `saved`: it is through, and shows as pressed until the page has it so. */
  ticking: Map<string, { done: boolean; saved?: boolean }>
  refusal: string | null
  /** Refused while something else was being typed: offered again beside the box. */
  left: string[]
  /** Too long: each comes to the box in its turn, to be shortened. */
  long: string[]
  /** Refused with the box empty: back into it. */
  back: string | null
  line: Promise<void>
  /** What the page gave last while the list was drawn: what is sent uses the newest, in the order pressed. */
  now: { onAdd?: (names: string[]) => Promise<boolean | void>; onTick?: (step: Step, done: boolean) => Promise<unknown> | void; steps: Step[]; say: ReturnType<typeof useToastIfAny>; label: string }
  drawn: number
  hear: Set<() => void>
  version: number
}
const WAITING = new Map<string, Waiting>()
const unsaved = (w: Waiting) => w.adding.length > 0 || [...w.ticking.values()].some((tick) => !tick.saved)
const told = (w: Waiting) => { w.version++; for (const hear of w.hear) hear() }
/** How long a saved tick shows as pressed while the page has not said so yet. */
const SHOWN_MS = 4000
let asks = false
/** Leaving while anything, of any record, is still on its way would lose it: the browser asks first. */
function askBeforeLeaving() {
  if (asks || typeof window === 'undefined') return
  asks = true
  window.addEventListener('beforeunload', (e) => { if ([...WAITING.values()].some(unsaved)) e.preventDefault() })
}
function waitingOf(key: string): Waiting {
  let w = WAITING.get(key)
  if (!w) WAITING.set(key, w = { adding: [], ticking: new Map(), refusal: null, left: [], long: [], back: null, line: Promise.resolve(), now: { steps: [], say: null, label: 'Steps' }, drawn: 0, hear: new Set(), version: 0 })
  return w
}
/** Nothing of a record nobody is looking at is kept once all of it is saved. */
const forget = (key: string, w: Waiting) => { if (!w.drawn && !unsaved(w)) WAITING.delete(key) }
const why = (err: unknown) => (err as Error)?.message || 'That did not go through. Try again.'

export function Steps<S extends Step>(props: StepsProps<S>) {
  // Another record starts afresh, with what is on its way for it alone.
  return <StepsOf key={JSON.stringify([props.table, props.of])} {...props} />
}

function StepsOf<S extends Step>({ of, table, steps, label = 'Steps', noun = 'step', onTick, onAdd, onOpen, after, menu, maxLength = 140 }: StepsProps<S>) {
  const box = useRef<HTMLInputElement>(null), said = useRef<HTMLDivElement>(null)
  const say = useToastIfAny()
  const [words, setWords] = useState('')
  const key = JSON.stringify([table, of]), w = useRef(waitingOf(key)).current
  useSyncExternalStore((hear) => { w.hear.add(hear); return () => { w.hear.delete(hear) } }, () => w.version, () => w.version)
  w.now = { onAdd, onTick: onTick as Waiting['now']['onTick'], steps, say, label }
  useEffect(() => { askBeforeLeaving(); w.drawn++; WAITING.set(key, w); return () => { w.drawn--; forget(key, w) } }, [key, w])
  const shown = (step: Step) => w.ticking.get(step.id)?.done ?? step.done
  const done = steps.filter(shown).length, waiting = unsaved(w)
  // A tick that is saved shows as pressed until the page has it so: no flicker while the page's own read is late.
  useEffect(() => {
    let any = false
    for (const [id, tick] of w.ticking) if (tick.saved && steps.find((step) => step.id === id)?.done === tick.done) { w.ticking.delete(id); any = true }
    if (any) told(w)
  })
  // A step refused while the box was empty comes back into it.
  useEffect(() => {
    if (w.back == null) return
    const back = w.back
    w.back = null
    if (words) w.left = [...w.left, back]; else setWords(back)
    told(w)
  })
  // A refusal is said under the box, which a long list may have pushed out of sight.
  useEffect(() => { if (w.refusal || w.left.length) said.current?.scrollIntoView?.({ block: 'nearest' }) }, [w.refusal, w.left.length]) // eslint-disable-line react-hooks/exhaustive-deps
  // One after another, in the order they were pressed, however fast that is.
  const next = (does: () => Promise<void>) => { w.line = w.line.then(does).then(() => new Promise<void>((drawn) => setTimeout(drawn))).then(() => forget(key, w)) }
  const tooLong = (name: string) => `“${name.slice(0, 40)}…” is too long: a ${noun} has up to ${maxLength} letters. Say more in its own page.`

  /** `keep`: what is being typed meanwhile, which stays in the box. */
  function add(names: string[], keep = '') {
    if (!onAdd || !names.length) return
    // One too long comes to the box to be shortened, each in its turn, and the rest are added: nothing pasted is lost.
    const fits = names.filter((name) => name.length <= maxLength), long = [...w.long, ...names.filter((name) => name.length > maxLength)]
    // Otherwise the box is free for the next one at once: nothing typed meanwhile is lost.
    setWords(keep || (long[0] ?? ''))
    w.long = keep ? long : long.slice(1)
    w.refusal = !keep && long.length ? tooLong(long[0]!) : null
    if (fits.length) {
      w.adding = [...w.adding, fits]
      next(async () => {
        let refused: string | null = null, added = false
        try { added = await w.now.onAdd!(fits) !== false } catch (err) { refused = why(err) }
        w.adding = w.adding.filter((each) => each !== fits)
        if (!added) {
          // The record has been left: said where the person is now, with the words, so that they are not lost unseen.
          if (!w.drawn) w.now.say?.({ tone: 'negative', message: `Not added to ${w.now.label.toLowerCase()}: ${fits.map((name) => `“${name}”`).join(', ')}${refused ? `. ${refused}` : ''}` })
          else {
            w.refusal = refused
            // Back in the box, unless the next one is being typed there: then they wait beside it.
            if (fits.length === 1 && !box.current?.value) w.back = fits[0]!
            else w.left = [...w.left, ...fits]
          }
        }
        told(w)
      })
    }
    told(w)
  }
  function tick(step: S) {
    if (w.ticking.has(step.id) || !onTick) return
    // What the person pressed, which is what is saved: not the opposite of whatever the step is when its turn comes.
    const pressed = { done: !shown(step) } as { done: boolean; saved?: boolean }
    w.ticking.set(step.id, pressed); w.refusal = null; told(w)
    next(async () => {
      // The step as the page has it now: renamed meanwhile, it is still this step. Made so by somebody else meanwhile,
      // there is nothing to save, and theirs is not undone.
      const latest = w.now.steps.find((s) => s.id === step.id) ?? step
      let refused: string | null = null
      try { if (latest.done !== pressed.done) await w.now.onTick!(latest, pressed.done) } catch (err) { refused = why(err) }
      if (refused) {
        w.ticking.delete(step.id)
        if (w.drawn) w.refusal = refused
        else w.now.say?.({ tone: 'negative', message: `“${step.name}” was not ${pressed.done ? 'ticked' : 'unticked'}. ${refused}` })
      } else {
        pressed.saved = true
        setTimeout(() => { if (w.ticking.get(step.id) === pressed) { w.ticking.delete(step.id); told(w); forget(key, w) } }, SHOWN_MS)
      }
      told(w)
    })
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) add(words.trim() ? [words.trim()] : []) }
    // It empties the box; a second one is the page's own.
    else if (e.key === 'Escape' && words) { e.stopPropagation(); setWords(''); w.refusal = null; told(w) }
  }
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const names = stepLines(e.clipboardData.getData('text/plain'))
    // One line is words like any other. Several go after what is typed already.
    if (names.length < 2) return
    e.preventDefault()
    add([...(words.trim() ? [words.trim()] : []), ...names])
  }

  if (!steps.length && !onAdd) return null
  return (
    <section aria-label={label} data-testid="steps" className="flex min-w-0 flex-col gap-1">
      {/* With none yet, only the box: most work has no steps. */}
      {steps.length > 0 && <div className="flex min-h-8 items-center gap-2">
        <h2 className="m-0 text-sm font-semibold text-ink">{label}</h2>
        <span className="text-[13px] text-ink-subtle" data-testid="steps-done" aria-live="polite">{done} of {steps.length}{waiting && ' · Saving…'}</span>
        {menu}
      </div>}
      {(steps.length > 0 || w.adding.length > 0) && <ol className="m-0 flex list-none flex-col p-0">
        {steps.map((step) => (
          <li key={step.id} data-testid="step" data-row={step.id} className="flex min-h-9 min-w-0 items-center gap-3 rounded-control px-1 hover:bg-hover">
            <Writes>{/* As pressed, at once; a refusal puts it back. */}
            <RoundTick checked={shown(step)} label={`Done: ${step.name}`} disabled={!onTick} saving={w.ticking.has(step.id) && !w.ticking.get(step.id)!.saved} onChange={() => tick(step)} testid="step-tick" /></Writes>
            <span className={cx('min-w-0 flex-1 py-1 text-sm wrap-anywhere [&_a]:font-normal [&_a]:text-ink [&_a:hover]:text-action', shown(step) && 'line-through [&_a]:!text-ink-subtle')}>
              <RecordLink table={table} rowId={step.id} name={step.name} canOpen={step.canOpen ?? true} onNavigate={onOpen && (() => onOpen(step))} />
            </span>
            {after && <span className="flex shrink-0 items-center gap-1.5">{after(step)}</span>}
          </li>
        ))}
        {w.adding.flat().map((name, i) => <li key={`${i} ${name}`} aria-busy data-testid="step-adding" className="flex min-h-9 items-center gap-3 px-1 text-sm text-ink-subtle"><span aria-hidden className="size-5 shrink-0 rounded-full border-[1.5px] border-border" /><span className="min-w-0 wrap-anywhere">{name}</span></li>)}
      </ol>}
      {onAdd && <Writes>
        <input ref={box} type="text" value={words} aria-label={`Add A ${noun[0]!.toUpperCase()}${noun.slice(1)}`} placeholder={`Add a ${noun}, then Enter`} data-testid="add-step"
          onChange={(e) => { setWords(e.target.value); if (w.refusal) { w.refusal = null; told(w) } }} onKeyDown={onKeyDown} onPaste={onPaste} className={inputClasses()} />
      </Writes>}
      <div ref={said}>{(w.refusal || w.left.length > 0 || w.long.length > 0) && <Notice tone="negative">{w.refusal}
        {w.long.length > 0 && <span className="block">{w.long.length === 1 ? 'One more line is' : `${w.long.length} more lines are`} too long, and {w.long.length === 1 ? 'comes' : 'come'} to the box next.</span>}
        {w.left.length > 0 && <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="wrap-anywhere">Not added: {w.left.map((name) => `“${name}”`).join(', ')}</span>
        <Button variant="quiet" onClick={() => { const again = w.left; w.left = []; add(again, words); box.current?.focus() }}>Try Again</Button><Button variant="quiet" onClick={() => { w.left = []; w.refusal = null; told(w); box.current?.focus() }}>Leave Out</Button></span>}</Notice>}</div>
    </section>
  )
}
