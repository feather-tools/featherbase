// #1963: the parts of a piece of work, on its open record: a task's steps, a ticket's sub-tickets. As quick as a checklist,
// and each is a record of its own, so what the app says after it (a person, a comment) can be there when it is needed.
import { useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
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
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), [refusal, setRefusal] = useState<string | null>(null), [ticking, setTicking] = useState<string | null>(null)
  const done = steps.filter((step) => step.done).length

  async function add(names: string[]) {
    if (!onAdd || busy || !names.length) return
    const long = names.find((name) => name.length > maxLength)
    if (long) return setRefusal(`“${long.slice(0, 40)}…” is too long: a ${noun} has up to ${maxLength} letters. Say more in its own page.`)
    setBusy(true); setRefusal(null)
    try { if (await onAdd(names) !== false) setWords('') } catch (err) { setRefusal((err as Error)?.message || 'That did not go through. Try again.') }
    setBusy(false)
    // Ready for the next one.
    box.current?.focus()
  }
  async function tick(step: S) {
    if (ticking) return
    setTicking(step.id)
    try { await onTick!(step) } catch (err) { setRefusal((err as Error)?.message || 'That did not go through. Try again.') }
    setTicking(null)
  }
  function onKeyDown(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) void add(words.trim() ? [words.trim()] : []) }
    // It empties the box; a second one is the page's own.
    else if (e.key === 'Escape' && words) { e.stopPropagation(); setWords(''); setRefusal(null) }
  }
  function onPaste(e: ClipboardEvent<HTMLInputElement>) {
    const names = stepLines(e.clipboardData.getData('text/plain'))
    // One line is words like any other. Several go after what is typed already.
    if (names.length < 2) return
    e.preventDefault()
    void add([...(words.trim() ? [words.trim()] : []), ...names])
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
      {steps.length > 0 && <ol className="m-0 flex list-none flex-col p-0">
        {steps.map((step) => (
          <li key={step.id} data-testid="step" data-row={step.id} className="flex min-h-9 min-w-0 items-center gap-3 rounded-control px-1 hover:bg-hover">
            <Writes>{/* As pressed, at once; a refusal puts it back. */}
            <RoundTick checked={ticking === step.id ? !step.done : step.done} label={`${step.done ? 'Not done' : 'Mark done'}: ${step.name}`} disabled={!onTick} saving={ticking === step.id} onChange={() => void tick(step)} testid="step-tick" /></Writes>
            <span className={cx('min-w-0 flex-1 py-1 text-sm wrap-anywhere [&_a]:font-normal [&_a]:text-ink [&_a:hover]:text-action', step.done && 'line-through [&_a]:!text-ink-subtle')}>
              <RecordLink table={table} rowId={step.id} name={step.name} canOpen={step.canOpen ?? true} onNavigate={onOpen && (() => onOpen(step))} />
            </span>
            {after && <span className="flex shrink-0 items-center gap-1.5">{after(step)}</span>}
          </li>
        ))}
      </ol>}
      {onAdd && <Writes>
        <input ref={box} type="text" value={words} readOnly={busy} aria-busy={busy || undefined} aria-label={`Add A ${noun[0]!.toUpperCase()}${noun.slice(1)}`} placeholder={`Add a ${noun}, then Enter`} data-testid="add-step"
          onChange={(e) => { setWords(e.target.value); setRefusal(null) }} onKeyDown={onKeyDown} onPaste={onPaste} className={inputClasses()} />
      </Writes>}
      {refusal && <Notice tone="negative">{refusal}</Notice>}
    </section>
  )
}
