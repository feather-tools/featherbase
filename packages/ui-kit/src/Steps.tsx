// #1963: the parts of a piece of work, on its open record: a task's steps, a ticket's sub-tickets. As quick as a checklist,
// and each is a record of its own, so what the app says after it (a person, a comment) can be there when it is needed.
import { useEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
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

export function Steps<S extends Step>(props: StepsProps<S>) {
  // Another record starts afresh. What was on its way for the one before is still saved to that one.
  return <StepsOf key={props.of} {...props} />
}

function StepsOf<S extends Step>({ table, steps, label = 'Steps', noun = 'step', onTick, onAdd, onOpen, after, menu, maxLength = 140 }: StepsProps<S>) {
  const box = useRef<HTMLInputElement>(null), said = useRef<HTMLDivElement>(null)
  const toast = useToastIfAny()
  const [words, setWords] = useState(''), [refusal, setRefusal] = useState<string | null>(null)
  /** On their way to the server: names being added, and steps being ticked. They show at once, as they will be. */
  const [adding, setAdding] = useState<string[][]>([]), [ticking, setTicking] = useState<ReadonlySet<string>>(new Set())
  /** Added names that were refused while something else was already being typed. */
  const [left, setLeft] = useState<string[]>([])
  const done = steps.filter((step) => step.done !== ticking.has(step.id)).length
  // One after another, in the order they were pressed, however fast that is. Each is sent the way this record's page
  // had it when it was pressed: another record opened meanwhile has its own.
  const line = useRef(Promise.resolve()), now = useRef(steps), here = useRef(true)
  now.current = steps
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const waiting = adding.length + ticking.size > 0
  // Leaving while something is still on its way would lose it: the browser asks first.
  useEffect(() => {
    if (!waiting) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [waiting])
  // A refusal is said under the box, which a long list may have pushed out of sight.
  useEffect(() => { if (refusal || left.length) said.current?.scrollIntoView?.({ block: 'nearest' }) }, [refusal, left.length])
  const next = (does: () => Promise<void>) => { line.current = line.current.then(does).then(() => new Promise((drawn) => setTimeout(drawn))) }
  const why = (err: unknown) => (err as Error)?.message || 'That did not go through. Try again.'

  function add(names: string[]) {
    if (!onAdd || !names.length) return
    // One too long comes back to be shortened, and the rest are added: nothing pasted is lost.
    const long = names.filter((name) => name.length > maxLength)
    names = names.filter((name) => name.length <= maxLength)
    setWords(long[0] ?? ''); setLeft((all) => [...all, ...long.slice(1)])
    setRefusal(long.length ? `“${long[0]!.slice(0, 40)}…” is too long: a ${noun} has up to ${maxLength} letters. Say more in its own page.` : null)
    if (!names.length) return
    // The box is free for the next one at once: nothing typed meanwhile is lost.
    setAdding((all) => [...all, names])
    next(async () => {
      let refused: string | null = null, added = false
      try { added = await onAdd(names) !== false } catch (err) { refused = why(err) }
      setAdding((all) => all.filter((each) => each !== names))
      if (added) return
      // The record has been left: said where the person is now, with the words, so that they are not lost unseen.
      if (!here.current) return toast?.({ tone: 'negative', message: `Not added to ${label.toLowerCase()}: ${names.map((name) => `“${name}”`).join(', ')}${refused ? `. ${refused}` : ''}` })
      setRefusal(refused)
      // Back in the box, unless the next one is being typed there: then they wait beside it.
      if (names.length === 1 && !box.current?.value) setWords(names[0]!)
      else setLeft((all) => [...all, ...names])
    })
  }
  function tick(step: S) {
    if (ticking.has(step.id) || !onTick) return
    // What the person pressed, which is what is saved: not the opposite of whatever the step is when its turn comes.
    const done = !step.done
    setTicking((all) => new Set(all).add(step.id)); setRefusal(null)
    next(async () => {
      // Somebody else has made it so meanwhile: there is nothing to save, and theirs is not undone.
      const already = here.current && now.current.find((s) => s.id === step.id)?.done === done
      try { if (!already) await onTick(step, done) } catch (err) { if (here.current) setRefusal(why(err)); else toast?.({ tone: 'negative', message: `“${step.name}” was not ${done ? 'ticked' : 'unticked'}. ${why(err)}` }) }
      setTicking((all) => new Set([...all].filter((id) => id !== step.id)))
    })
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) add(words.trim() ? [words.trim()] : []) }
    // It empties the box; a second one is the page's own.
    else if (e.key === 'Escape' && words) { e.stopPropagation(); setWords(''); setRefusal(null) }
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
        <span className="text-[13px] text-ink-subtle" data-testid="steps-done">{done} of {steps.length}{waiting && ' · Saving…'}</span>
        {menu}
      </div>}
      {(steps.length > 0 || adding.length > 0) && <ol className="m-0 flex list-none flex-col p-0">
        {steps.map((step) => (
          <li key={step.id} data-testid="step" data-row={step.id} className="flex min-h-9 min-w-0 items-center gap-3 rounded-control px-1 hover:bg-hover">
            <Writes>{/* As pressed, at once; a refusal puts it back. */}
            <RoundTick checked={step.done !== ticking.has(step.id)} label={`Done: ${step.name}`} disabled={!onTick} saving={ticking.has(step.id)} onChange={() => tick(step)} testid="step-tick" /></Writes>
            <span className={cx('min-w-0 flex-1 py-1 text-sm wrap-anywhere [&_a]:font-normal [&_a]:text-ink [&_a:hover]:text-action', step.done !== ticking.has(step.id) && 'line-through [&_a]:!text-ink-subtle')}>
              <RecordLink table={table} rowId={step.id} name={step.name} canOpen={step.canOpen ?? true} onNavigate={onOpen && (() => onOpen(step))} />
            </span>
            {after && <span className="flex shrink-0 items-center gap-1.5">{after(step)}</span>}
          </li>
        ))}
        {adding.flat().map((name, i) => <li key={`${i} ${name}`} aria-busy data-testid="step-adding" className="flex min-h-9 items-center gap-3 px-1 text-sm text-ink-subtle"><span aria-hidden className="size-5 shrink-0 rounded-full border-[1.5px] border-border" /><span className="min-w-0 wrap-anywhere">{name}</span></li>)}
      </ol>}
      {onAdd && <Writes>
        <input ref={box} type="text" value={words} aria-label={`Add A ${noun[0]!.toUpperCase()}${noun.slice(1)}`} placeholder={`Add a ${noun}, then Enter`} data-testid="add-step"
          onChange={(e) => { setWords(e.target.value); setRefusal(null) }} onKeyDown={onKeyDown} onPaste={onPaste} className={inputClasses()} />
      </Writes>}
      <div ref={said}>{(refusal || left.length > 0) && <Notice tone="negative">{refusal}{left.length > 0 && <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="wrap-anywhere">Not added: {left.map((name) => `“${name}”`).join(', ')}</span>
        <Button variant="quiet" onClick={() => { const again = left, typed = words; setLeft([]); add(again); if (typed) setWords(typed); box.current?.focus() }}>Try Again</Button><Button variant="quiet" onClick={() => { setLeft([]); setRefusal(null); box.current?.focus() }}>Leave Out</Button></span>}</Notice>}</div>
    </section>
  )
}
