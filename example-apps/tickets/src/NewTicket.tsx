// A new ticket, written beside the list (on a phone, over the page). Its first words come from the box above the list.
import { useEffect, useState } from 'react'
import { Field, X, buttonClasses } from '@featherbase/ui-kit'
import { act, failed } from './api'
import { Fields, PersonBox, TypeSelect, box, fieldsOf } from './ticket-fields'
import { configuredTypes } from './ticket-words'
import { nameOf, useLeaveWarning } from './work'
import { Sign, small, type Raising, type Screen } from './layouts/parts'
import { given } from './moves'

/** What was being written, kept when something else was opened, until it is raised or given up. */
interface Kept { title: string; kind: string; original: string; details: Record<string, string>; urgent: boolean; raiser: string }
let kept: Kept | null = null

/** `onRaised`: opens it in the list, also where a search would hide it. */
export function NewTicket({ s, start, onRaised = (id) => s.move({ ticket: id, full: false }) }: { s: Screen; start: Raising; onRaised?: (id: string) => void }) {
  const [was] = useState(kept)
  const [title, setTitle] = useState(start.title || was?.title || ''), [kind, setKind] = useState(was?.kind ?? start.kind), [original, setOriginal] = useState(was?.original ?? ''), [details, setDetails] = useState<Record<string, string>>(was?.details ?? {})
  const [urgent, setUrgent] = useState(was?.urgent ?? start.urgent), [raiser, setRaiser] = useState(was?.raiser ?? ''), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const fields = fieldsOf(kind), known = new Set(fields.map((f) => f.name)), open = configuredTypes[kind]?.details_visible_to === 'everyone'
  useEffect(() => { kept = original.trim() || Object.values(details).some((v) => v.trim()) ? { title, kind, original, details, urgent, raiser } : null }, [title, kind, original, details, urgent, raiser])
  useEffect(() => () => { if (kept) s.work.setSaid({ words: `Your new ticket is kept. Press Enter in "Raise a ticket" to go on with it` }) }, [])
  const giveUp = () => { kept = null; s.setRaising(null) }
  useLeaveWarning(Boolean(original.trim()))
  async function raise() {
    setBusy(true); setError('')
    try {
      const { ticket } = await act('create', { title, original, kind, details: given(Object.fromEntries(Object.entries(details).filter(([k]) => known.has(k)))), ...(urgent ? { urgent: true } : {}), ...(raiser ? { raiser } : {}) })
      kept = null
      await s.reload()
      onRaised(ticket.row_id)
      s.work.setSaid({ words: `"${ticket.title}" raised as ${ticket.row_id}${ticket.owner === s.me ? '' : ` for ${nameOf(ticket.owner)}`}` })
    } catch (err) { setError(failed(err)); setBusy(false) }
  }
  return (
    <section aria-label="New ticket" data-testid="new-ticket" className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
      <div className="flex min-h-[3.25rem] shrink-0 items-center gap-2 px-5 pt-1"><h2 className="m-0 flex-1 text-base font-semibold text-ink">New Ticket</h2><Sign label="Close" testid="close" onClick={() => s.setRaising(null)}><X size={17} aria-hidden /></Sign></div>
      <form className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-auto px-5 pb-5" onSubmit={(e) => { e.preventDefault(); if (!busy) void raise() }}>
        <Field label="Subject" hint="Everyone who opens Tickets sees this line."><input value={title} required maxLength={160} autoFocus={!start.title} onChange={(e) => setTitle(e.target.value)} className={box()} data-testid="new-title" /></Field>
        {s.session.capabilities.change_raiser && <Field label="Raised For" hint="Leave it empty when the ticket is yours. For somebody else it becomes their ticket, and says that you raised it for them."><PersonBox name="raiser" label="Raised For" placeholder="Yourself" value={raiser} onChange={setRaiser} /></Field>}
        <Field label="Type"><TypeSelect value={kind} onChange={setKind} /></Field>
        <Field label="What do you need?" hint={open ? 'Everyone who opens Tickets can read this.' : `Private: only ${raiser && raiser !== s.me ? 'they' : 'you'}, whoever it is assigned to, support, and people it is shared with read this.`}>
          <textarea value={original} required autoFocus={Boolean(start.title)} rows={5} onChange={(e) => setOriginal(e.target.value)} className={box('!min-h-28 py-2 field-sizing-content')} data-testid="new-message" /></Field>
        <Fields fields={fields} values={details} onChange={(name, value) => setDetails((d) => ({ ...d, [name]: value }))} />
        <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="m-0 size-4 accent-[var(--color-action)]" data-testid="new-urgent" />Urgent: to be done before the others</label>
        {error && <p role="alert" className="m-0 text-sm text-negative">{error}</p>}
        <div className="flex gap-2"><button disabled={busy} className={buttonClasses({ variant: 'primary', className: 'min-h-8 !text-sm' })} data-testid="raise">{busy ? 'Raising…' : 'Raise Ticket'}</button>
          <button type="button" disabled={busy} className={small('', 'quiet')} onClick={giveUp}>Cancel</button></div>
      </form>
    </section>
  )
}
