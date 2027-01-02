// CUSTOM (Featherbase has no text you change where it stands): a title or a description that is its own box. It is saved
// when you leave it, on its own, so a change somebody made to another part of the row is never written over. If they
// changed these same words, nothing is saved: both versions show here, and you choose. Nothing typed is thrown away.
import { useEffect, useRef, useState } from 'react'
import { buttonClasses, cx, TextArea } from '@featherbase/ui-kit'
import { placeKey, useLeaveWarning, type Place, type Work } from '../work'

/** Featherbase's box for long text starts two lines tall. Here it is one line until something is written. */
const ONE_LINE = '!min-h-9'

export function InPlace({ work, place, value, label, placeholder = label, needed = false, many = false, field = false, className, testid, words }: {
  work: Work; place: Place; value: string; label: string; placeholder?: string
  /** It cannot be left empty: an empty one goes back to what it was. */
  needed?: boolean
  /** Enter starts a new line, instead of saving. */
  many?: boolean
  /** Featherbase's own box for long text, for text that is a part of the page of its own. */
  field?: boolean
  className?: string; testid: string
  /** What the message says once it is saved. */
  words: string
}) {
  const draft = work.drafts[placeKey(place)], Box = field ? TextArea : 'textarea'
  const [text, setText] = useState(draft?.mine ?? value)
  const [busy, setBusy] = useState(false)
  // `from`: the words this person started from. They are what the save is checked against.
  const now = useRef({ text, from: draft?.was ?? value, busy: false, here: true, work })
  now.current.text = text
  now.current.work = work
  const dirty = text.trim() !== now.current.from.trim()
  useLeaveWarning(dirty)
  const start = (from: string) => { now.current.from = from; now.current.text = from; setText(from) }
  // New words from the server show at once, unless this person is in the middle of their own.
  useEffect(() => { if (!work.drafts[placeKey(place)] && now.current.text.trim() === now.current.from.trim()) start(value) }, [value])

  async function save(was: string) {
    const at = now.current, mine = at.text.trim()
    if (needed && !mine) { at.work.setDraft(place, null); return start(value) }
    at.busy = true
    setBusy(true)
    const saved = await at.work.write(place, was, mine, words)
    at.busy = false
    if (at.here) { setBusy(false); if (saved) start(mine) }
    else if (!saved) at.work.tell(`${label}: your words are not saved yet. Open it again to choose`)
  }
  // Leaving the page another way (Back, a row in the sidebar) takes the box away without it losing the cursor first.
  useEffect(() => {
    const at = now.current
    at.here = true
    return () => { at.here = false; if (!at.busy && !at.work.drafts[placeKey(place)] && at.text.trim() !== at.from.trim()) void save(at.from) }
  }, [])

  return (
    <div className={cx('grid min-w-0 gap-2', field ? 'shrink-0' : 'flex-1')}>
      <Box rows={1} value={text} readOnly={busy} aria-label={label} placeholder={placeholder} data-testid={testid}
        className={field ? cx(ONE_LINE, className) : cx('-mx-2 block w-[calc(100%+1rem)] resize-none rounded-lg border-0 bg-transparent px-2 py-1 field-sizing-content text-ink outline-none placeholder:text-ink-subtle hover:bg-hover focus:outline-2 focus:outline-focus', className)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (draft) return work.setDraft(place, { ...draft, mine: text })
          if (dirty) void save(now.current.from)
          else start(value)
        }}
        onKeyDown={(e) => {
          const box = e.currentTarget
          if (e.key === 'Enter' && !many) { e.preventDefault(); box.blur() }
          if (e.key === 'Escape') { if (!draft) start(value); setTimeout(() => box.blur()) }
        }} />
      {draft && <div role="alert" className="grid gap-2 rounded-lg bg-caution-tint px-3 py-2 text-sm text-ink" data-testid="clash">
        <p className="m-0">{draft.now === undefined ? `Not saved yet: ${draft.why}` : `${draft.who} changed this while you were typing. Theirs says:`}</p>
        {draft.now !== undefined && <p className="m-0 max-h-40 overflow-auto whitespace-pre-wrap" data-testid="theirs">{draft.now || '(empty)'}</p>}
        <div className="flex gap-2">
          <button type="button" disabled={busy} className={buttonClasses({ className: 'min-h-8' })} onClick={() => void save(draft.now ?? draft.was)}>{draft.now === undefined ? 'Try Again' : 'Save Mine'}</button>
          <button type="button" disabled={busy} className={buttonClasses({ variant: 'quiet', className: 'min-h-8' })} onClick={() => { work.setDraft(place, null); start(draft.now ?? value) }}>{draft.now === undefined ? 'Drop Mine' : 'Use Theirs'}</button>
        </div>
      </div>}
    </div>
  )
}
