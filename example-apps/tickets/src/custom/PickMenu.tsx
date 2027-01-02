// CUSTOM (swap for a Featherbase part later): "Find a person" among those who handle tickets, and what a change asks for
// before it is made. The box they open in is Featherbase's own.
import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, OpenInFeatherbase, PersonById, PickMenu, anchorOf, RowPersonLabel, cx, inputClasses, menuItemClasses, type Anchor, type PickOption, Button } from '@featherbase/ui-kit'
import { describe, type Described, type Person } from '../api'
import { found } from '../layouts/logic'
import { Fields, startValues } from '../ticket-fields'
import type { ConfiguredField } from '../ticket-words'

/** "Find a person": the people a ticket may be given to, as the settings name them, found as you type by anything the
 *  platform says of them. Until it has answered, they stand there by name. */
export function PeopleMenu({ anchor, people, now, me, label = 'Find a person', nobody = 'Nobody', onPick, onNobody, onClose }: {
  anchor: Anchor; people: Person[]; now?: string | null; me: string; label?: string; /** What having nobody is called. */ nobody?: string; onPick: (person: Person) => void; /** Takes it from whoever has it. */ onNobody?: () => void; onClose: () => void
}) {
  const [words, setWords] = useState(''), [at, setAt] = useState(0), list = useRef<HTMLDivElement>(null)
  const [who, setWho] = useState<Record<string, Described>>({}), ids = people.map((p) => p.row_id).join()
  useEffect(() => { let here = true; if (ids) describe(ids.split(',')).then((all) => { if (here) setWho(all) }, () => undefined); return () => { here = false } }, [ids])
  const says = (p: Person) => { const label = who[p.row_id]?.label; return [who[p.row_id]?.name ?? p.full_name, label?.code, label?.role, label?.place, label?.email] }
  const some = people.filter((p) => !words.trim() || found(words.trim(), ...says(p))), sorted = [...some.filter((p) => p.row_id === me), ...some.filter((p) => p.row_id !== me)]
  const lines = [...sorted.map((p) => ({ key: p.row_id, does: () => onPick(p), words: <RowPersonLabel layout="stacked" inLink person={{ id: p.row_id, name: `${who[p.row_id]?.name ?? p.full_name}${p.row_id === me ? ' (me)' : ''}`, label: who[p.row_id]?.label, can_open: false }} /> })), ...(onNobody && !words.trim() ? [{ key: '', words: nobody, does: onNobody }] : [])]
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: 'nearest' }) }, [at])
  return (
    <PickMenu scrolls anchor={anchor} onClose={onClose} label={label}>
      <input autoFocus value={words} placeholder={label} aria-label={label} role="combobox" aria-expanded={lines.length > 0} aria-controls="person-matches" autoComplete="off" data-testid="pick-person" className={inputClasses('w-full')}
        onChange={(e) => { setWords(e.target.value); setAt(0) }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); lines[at]?.does() }
          if (lines.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length) }
        }} />
      <div ref={list} id="person-matches" role="listbox" aria-label="People" className={cx('flex max-h-64 flex-col overflow-y-auto', lines.length > 0 && 'mt-1')}>
        {lines.map((l, i) => <button key={l.key} type="button" role="option" aria-selected={i === at} tabIndex={-1} data-testid="person-option" className={cx(menuItemClasses(), 'shrink-0 gap-2 !py-1.5', i === at && 'bg-hover')} onClick={l.does}>
          <span className={cx('min-w-0 flex-1 text-left whitespace-normal', !l.key && 'text-ink-subtle')}>{l.words}</span>{l.key && l.key === now && <Check size={15} aria-hidden />}</button>)}
      </div>
      {!lines.length && <p className="m-0 px-2 pt-2 pb-1 text-sm text-ink-subtle">{people.length ? 'Nobody by that name handles tickets.' : 'Nobody is set up to handle tickets yet.'}</p>}
    </PickMenu>
  )
}

/** One person of a form, chosen from `people` with the same list; `nobody` is what leaving it means. */
export function PersonField({ label, people, me, value, nobody, onChange }: { label: string; people: Person[]; me: string; value: string | null; nobody: string; onChange: (id: string | null) => void }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null), choose = (id: string | null) => { onChange(id); setAnchor(null) }
  return <>
    <button type="button" aria-label={`${label}: ${people.find((p) => p.row_id === value)?.full_name ?? nobody}`} aria-haspopup="listbox" aria-expanded={!!anchor} data-testid="person-field" onClick={(e) => setAnchor(anchorOf(e.currentTarget))}
      className={inputClasses('flex min-h-9 items-center gap-2 text-left !text-sm')}>
      <span className="min-w-0 flex-1">{value ? <PersonById id={value} given={people.find((p) => p.row_id === value)?.full_name} layout="stacked" inLink className="w-full" /> : nobody}</span><ChevronDown size={16} aria-hidden className="shrink-0 text-ink-subtle" /></button>
    {anchor && <PeopleMenu anchor={anchor} people={people} me={me} now={value} nobody={nobody} onPick={(p) => choose(p.row_id)} onNobody={() => choose(null)} onClose={() => setAnchor(null)} />}
  </>
}

/** What a change asks for first, in a small box where it was chosen. */
export interface Asking { title: string; button?: string; note?: string; fields: ConfiguredField[]; bad?: boolean; /** Keeps what is typed until it is sent or closed, as the platform keeps a comment. */ kept?: { of: () => Record<string, string> | undefined; keep: (values: Record<string, string> | null) => void }; onDone: (values: Record<string, string>) => Promise<boolean> }
export function AskMenu({ anchor, title, button = title, note, fields, bad, kept, onDone, onClose }: Asking & { anchor: Anchor; onClose: () => void }) {
  // The browser itself holds back a form with an empty box, but not one with nobody chosen.
  const [begun] = useState(() => startValues(fields)), [values, setValues] = useState(() => ({ ...begun, ...kept?.of() })), missing = fields.some((f) => f.type === 'person' && f.required && !values[f.name]), [busy, setBusy] = useState(false), changed = JSON.stringify(values) !== JSON.stringify(begun)
  useEffect(() => { kept?.keep(changed ? values : null) }, [values])
  const close = () => { kept?.keep(null); onClose() }
  return (
    <PickMenu scrolls anchor={anchor} onClose={close} label={title} held={changed}>
      <form className="grid gap-3 p-1.5" data-testid="asks" onSubmit={async (e) => { e.preventDefault(); if (busy) return; setBusy(true); if (await onDone(values)) kept?.keep(null); else setBusy(false) }}>
        <b className="text-sm font-semibold text-ink">{title}</b>
        {note && <p className="m-0 -mt-2 text-[13px] text-ink-subtle">{note}</p>}
        <Fields fields={fields} values={values} focus onChange={(name, value) => setValues((v) => ({ ...v, [name]: value }))} />
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={close} variant="quiet" className="min-h-8 !text-sm">Close</Button>
          <Button type="submit" disabled={busy || missing} autoFocus={!fields.length} variant={bad ? 'danger' : 'primary'} className="min-h-8 !text-sm" data-testid="asks-done">{busy ? 'Saving…' : button}</Button>
        </div>
      </form>
    </PickMenu>
  )
}

/** The button look taken back to a line of a menu, its icon in front. */
const LINE = cx(menuItemClasses(), '!min-h-[34px] flex-row-reverse !justify-end !border-0 !bg-transparent !font-normal no-underline hover:!bg-hover focus-visible:!bg-hover')
/** The More menu of one open record: Featherbase's own short list, and its own Open in Featherbase as the last line, a link
 *  so that Cmd-click opens a new tab. That part decides who is offered it and where it leads. Its ChoiceMenu takes only
 *  buttons, so the list is drawn again here, as it draws it. */
export function RecordMenu({ anchor, label, options, record, width = 208, onPick, onClose }: { anchor: Anchor; label: string; options: PickOption[]; record: { table: string; row: string }; width?: number; onPick: (label: string) => void; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => first.current?.focus(), [])
  return (
    <PickMenu anchor={anchor} onClose={onClose} label={label} width={width}>
      <div role="menu" aria-label={label} className="flex flex-col"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
          e.preventDefault()
          const lines = [...e.currentTarget.querySelectorAll<HTMLElement>('button,a')], at = lines.indexOf(document.activeElement as HTMLElement)
          lines[(at + (e.key === 'ArrowDown' ? 1 : -1) + lines.length) % lines.length]?.focus()
        }}
        // Once the browser has followed the link, in a new tab too.
        onClick={(e) => { if ((e.target as Element).closest('a')) setTimeout(onClose) }}>
        {options.map(({ label: words, icon, bad }, i) => <button key={words} ref={i === 0 ? first : undefined} type="button" role="menuitem" className={cx(menuItemClasses(), 'gap-2')} onClick={() => onPick(words)}>{icon}<span className={cx('flex-1 text-left', bad && 'text-negative')}>{words}</span></button>)}
        <OpenInFeatherbase {...record} className={LINE} />
      </div>
    </PickMenu>
  )
}
