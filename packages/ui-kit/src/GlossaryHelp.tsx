// #629, #1674: a "?" beside a word, on any app's page and in the Admin. Pressing it opens the word's meaning, from the
// instance's glossary, in place; Escape, a press outside or the "?" again closes it.
//
//   <GlossaryHelp table="shelves.assignment" column="job" />   the terms that describe a Table, or one of its columns
//   <GlossaryHelp word="Coverage" />                           the terms of that name; `app` for one app's only
//
// With no such term, or no glossary to read, it shows nothing.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { iconButtonClasses } from './Button'
import { cx } from './cx'
import { CircleHelp } from './icons'
import { usePlatformRead } from './platform'
import { RecordLink } from './RecordLink'
import { useTopLayer } from './TopLayer'

/** A term of the glossary, as GET /api/glossary answers it. */
export interface GlossaryTerm {
  id: string
  /** Whether this person may open the term's record. */
  canOpen: boolean
  term: string
  /** The app that ships the term, or null for the instance's own. */
  app: string | null
  appTitle: string | null
  definition: string
  examples: string[]
  avoid: { word: string; reason: string | null }[]
  /** columnLabel: the column's label, as forms show it. */
  describes: { table: string; column: string | null; columnLabel: string | null }[]
  /** #1037: the file URL of a picture shown with the definition, such as a
   *  diagram of how words relate; null when there is none. */
  picture: string | null
  /** An app's term someone here reworded. */
  editedHere: boolean
  /** …and the app has since shipped different wording of its own. */
  appWordingChanged: boolean
}

/** Which word the "?" stands beside. */
type Word = { table: string; column?: string; word?: undefined; app?: undefined } | { word: string; app?: string; table?: undefined; column?: undefined }

const fold = (word: string) => word.trim().toLocaleLowerCase()
function isFor(term: GlossaryTerm, { table, column, word, app }: Word): boolean {
  if (word !== undefined) return fold(term.term) === fold(word) && (app === undefined || term.app === app)
  return term.describes.some((d) => d.table === table && d.column === (column ?? null))
}

/** The way from a term's help to the glossary; the Admin gives its own, which stays in the page. */
export type GlossaryWay = (term: GlossaryTerm, look: { className: string; onClick: () => void; children: ReactNode }) => ReactNode

export function GlossaryHelp({ className, toGlossary, ...word }: Word & { className?: string; toGlossary?: GlossaryWay }) {
  const glossary = usePlatformRead<{ terms: GlossaryTerm[] }>('/api/glossary', { topics: ['glossary'] })
  const terms = (glossary.data?.terms ?? []).filter((term) => isFor(term, word))
  if (!terms.length) return null
  return (
    // Negative margins: the "?" never makes its line (a field's label) taller.
    <span className={cx('-my-1.5 inline-flex align-middle max-sm:-my-3', className)}>
      {terms.map((term) => <TermHelp key={term.id} term={term} toGlossary={toGlossary} />)}
    </span>
  )
}

/** On an app's page: only for someone who can use the Admin, where the glossary is, and in a new tab, so they stay in
 *  the app. */
function GlossaryInANewTab({ id, ...look }: { id: string; className: string; onClick: () => void; children: ReactNode }) {
  const me = usePlatformRead<{ capabilities?: { admin?: boolean } }>('/api/whoami')
  if (me.data?.capabilities?.admin !== true) return null
  return <a href={`/featherbase/admin/glossary#term-${id}`} target="_blank" rel="noreferrer" {...look} />
}

function TermHelp({ term, toGlossary }: { term: GlossaryTerm; toGlossary?: GlossaryWay }) {
  const [open, setOpen] = useState(false)
  const button = useRef<HTMLSpanElement>(null)
  const panel = useRef<HTMLSpanElement>(null)
  const panelId = useId()

  // Above whatever holds the word: a side panel that scrolls, or a modal dialog, which covers the rest of the page.
  useTopLayer(open, panel, button, 'below-fit')

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (!panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      // The help closes first: a dialog or side panel it is in hears nothing.
      e.preventDefault()
      e.stopPropagation()
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const way = {
    className: 'mt-2 inline-flex min-h-8 items-center text-action underline underline-offset-2 max-sm:min-h-11',
    onClick: () => setOpen(false),
    children: 'Open in the glossary',
  }
  return (
    <>
      {/* Not a <button>: in a label around its field, the label would take the "?" for its control, and pressing the
          word would open the help instead of reaching the field. */}
      <span
        ref={button}
        role="button"
        tabIndex={0}
        aria-label={`What is ${term.term}?`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        data-testid="glossary-help"
        onClick={(e) => {
          // Inside a field's label: never also focus or toggle its control.
          e.preventDefault()
          setOpen((o) => !o)
        }}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return
          e.preventDefault()
          setOpen((o) => !o)
        }}
        className={iconButtonClasses('cursor-pointer size-7 text-ink-subtle hover:text-action max-sm:size-11')}
      >
        <CircleHelp aria-hidden size={16} />
      </span>
      {open && (
        // Spans throughout: the word may be in a label, a heading or a line of text.
        <span
          ref={panel}
          id={panelId}
          role="dialog"
          aria-label={term.term}
          data-testid="glossary-help-panel"
          // Inside a field's label: reading the help never focuses or toggles its control. A link still opens.
          onClick={(e) => { if (!(e.target as Element).closest('a')) e.preventDefault() }}
          className="absolute z-50 block w-80 whitespace-normal rounded-card border border-border bg-surface p-3 text-left text-sm font-normal normal-case text-ink shadow-lg"
        >
          <span className="block font-semibold"><RecordLink table="Glossary Term" rowId={term.id} name={term.term} canOpen={term.canOpen}
            onNavigate={toGlossary ? undefined : (href) => { window.open(href, '_blank', 'noopener') }} /></span>
          <span className="mt-1 block [overflow-wrap:anywhere]">{term.definition}</span>
          {term.examples.length > 0 && (
            <span role="list" className="mt-2 block space-y-0.5 pl-5 text-ink-muted">
              {term.examples.map((example) => <span key={example} role="listitem" className="list-item list-disc">{example}</span>)}
            </span>
          )}
          {term.avoid.length > 0 && (
            <span className="mt-2 block text-ink-muted">
              <span className="font-medium text-ink">Avoid: </span>
              {term.avoid.map((a) => (a.reason ? `${a.word} (${a.reason})` : a.word)).join(', ')}
            </span>
          )}
          {toGlossary ? toGlossary(term, way) : <GlossaryInANewTab id={term.id} {...way} />}
        </span>
      )}
    </>
  )
}
