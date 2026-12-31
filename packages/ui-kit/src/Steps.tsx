// #1963: the parts of a piece of work, on its open record: a task's steps, a ticket's sub-tickets. As quick as a checklist,
// and each is a record of its own, so what the app says after it (a person, a comment) can be there when it is needed.
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from './Button'
import { cx } from './cx'
import { inputClasses } from './Field'
import { Writes } from './LookOnly'
import { Notice } from './Notice'
import { RecordLink } from './RecordLink'
import { RoundTick } from './RoundTick'

export interface Step { id: string; name: string; done: boolean; /** Whether the viewer may open it; missing means yes. */ canOpen?: boolean }

/** Several lines, as pasted from a mail or a document: one step each, without the bullet, number or tick box before it. */
export const stepLines = (text: string): string[] =>
  text.split(/\r?\n/).map((line) => line.replace(/^\s*(?:(?:[-*•–]|\d{1,3}[.)])\s+)?(?:\[[ xX]?\]\s*)?/, '').trim()).filter(Boolean)

export function Steps<S extends Step>({ table, steps, label = 'Steps', noun = 'step', onTick, onAdd, onOpen, after, menu, maxLength = 140 }: {
  /** The Table the steps are records of. */
  table: string
  /** In their order. */
  steps: S[]
  label?: string
  /** What one is called, in "Add a step". */
  noun?: string
  /** Without it nothing can be ticked. It resolves once the page has the new state. */
  onTick?: (step: S) => Promise<unknown> | void
  /** Adds them, in this order. Resolves to whether they were added; what it throws is said under the box, and the words stay. */
  onAdd?: (names: string[]) => Promise<boolean | void>
  /** Opens one in place, on a page that can; otherwise its link does. */
  onOpen?: (step: S) => void
  /** What the app says after a step's name. */
  after?: (step: S) => ReactNode
  /** Beside the heading: what can be done with all of them. */
  menu?: ReactNode
  maxLength?: number
}) {
  const box = useRef<HTMLInputElement>(null)
  const [words, setWords] = useState(''), [refusal, setRefusal] = useState<string | null>(null)
  /** On their way to the server: names being added, and steps being ticked. They show at once, as they will be. */
  const [adding, setAdding] = useState<string[][]>([]), [ticking, setTicking] = useState<ReadonlySet<string>>(new Set())
  /** Added names that were refused while something else was already being typed. */
  const [left, setLeft] = useState<string[]>([])
  const done = steps.filter((step) => step.done !== ticking.has(step.id)).length
  // One after another, in the order they were pressed, however fast that is. What the page gave last is what is called.
  const line = useRef(Promise.resolve()), now = useRef({ onAdd, onTick, steps })
  now.current = { onAdd, onTick, steps }
  const next = (does: () => Promise<void>) => { line.current = line.current.then(does).then(() => new Promise((drawn) => setTimeout(drawn))) }
  const why = (err: unknown) => (err as Error)?.message || 'That did not go through. Try again.'

  function add(names: string[]) {
    if (!onAdd || !names.length) return
    const long = names.find((name) => name.length > maxLength)
    if (long) return setRefusal(`“${long.slice(0, 40)}…” is too long: a ${noun} has up to ${maxLength} letters. Say more in its own page.`)
    // The box is free for the next one at once: nothing typed meanwhile is lost.
    setWords(''); setRefusal(null); setAdding((all) => [...all, names])
    next(async () => {
      let refused: string | null = null, added = false
      try { added = await now.current.onAdd!(names) !== false } catch (err) { refused = why(err) }
      setAdding((all) => all.filter((each) => each !== names))
      if (added) return
      setRefusal(refused)
      // Back in the box, unless the next one is being typed there: then they wait beside it.
      if (names.length === 1 && !box.current?.value) setWords(names[0]!)
      else setLeft((all) => [...all, ...names])
    })
  }
  function tick(step: S) {
    if (ticking.has(step.id)) return
    setTicking((all) => new Set(all).add(step.id)); setRefusal(null)
    next(async () => {
      try { await now.current.onTick!(now.current.steps.find((s) => s.id === step.id) ?? step) } catch (err) { setRefusal(why(err)) }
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
        <span className="text-[13px] text-ink-subtle" data-testid="steps-done">{done} of {steps.length}</span>
        {menu}
      </div>}
      {(steps.length > 0 || adding.length > 0) && <ol className="m-0 flex list-none flex-col p-0">
        {steps.map((step) => (
          <li key={step.id} data-testid="step" data-row={step.id} className="flex min-h-9 min-w-0 items-center gap-3 rounded-control px-1 hover:bg-hover">
            <Writes>{/* As pressed, at once; a refusal puts it back. */}
            <RoundTick checked={step.done !== ticking.has(step.id)} label={`${step.done ? 'Not done' : 'Mark done'}: ${step.name}`} disabled={!onTick} saving={ticking.has(step.id)} onChange={() => tick(step)} testid="step-tick" /></Writes>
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
      {(refusal || left.length > 0) && <Notice tone="negative">{refusal}{left.length > 0 && <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="wrap-anywhere">Not added: {left.map((name) => `“${name}”`).join(', ')}</span>
        <Button variant="quiet" onClick={() => { setLeft([]); add(left) }}>Try Again</Button><Button variant="quiet" onClick={() => { setLeft([]); setRefusal(null) }}>Leave Out</Button></span>}</Notice>}
    </section>
  )
}
