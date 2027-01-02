// #1961: who raised a ticket, on the new-ticket form and on the ticket: a person, or an email address. An address
// nobody has adds that person when the ticket is saved, and the form says so before.
import { useId, useRef, type FocusEvent, type KeyboardEvent } from 'react'
import { PersonPicker, usePlatform, type FoundRecord } from '@featherbase/ui-kit'
import { Label } from './ticket-fields'

/** A person by their id, or the address of somebody who is not in Featherbase, with the name to add them under. */
export type Raiser = { id: string } | { address: string; name: string }

/** What an action takes: `raiser` and `raiser_name`, or `new_raiser` and `new_raiser_name`. */
export function raiserPayload(field: 'raiser' | 'new_raiser', raiser: Raiser | null): Record<string, string> {
  if (!raiser) return {}
  if ('id' in raiser) return { [field]: raiser.id }
  return { [field]: raiser.address, ...(raiser.name.trim() ? { [`${field}_name`]: raiser.name.trim() } : {}) }
}

/** The mark of an address among what the picker offers, whose ids are otherwise people's. */
const NEW = 'address:'
const isAddress = (typed: string) => /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/.test(typed)
/** Whether a found person's line shows this very address, and not a longer one that has it inside. */
const isTheirs = (line: string, address: string) => line.toLowerCase().split(/[\s·,()<>]+/).includes(address.toLowerCase())

export function RaisedBy({ title, value, onChange }: { title: string; value: Raiser | null; onChange: (raiser: Raiser | null) => void }) {
  const calls = usePlatform()
  const box = useId()
  // What is written in the box and not yet picked.
  const typed = useRef('')
  const chosen = value && 'address' in value ? value : null
  // A later choice wins over an answer still coming.
  const choices = useRef(0)

  async function people(words: string): Promise<{ row_id: string; label: string }[]> {
    return (await calls.get<{ people: { row_id: string; label: string }[] }>(`/api/people/pick?q=${encodeURIComponent(words)}&limit=20`)).people
  }
  async function find(words: string): Promise<FoundRecord[]> {
    const found = await people(words)
    const address = words.trim()
    return [
      ...found.map((each) => ({ id: each.row_id, name: each.label })),
      ...(isAddress(address) && !found.some((each) => isTheirs(each.label, address))
        ? [{ id: NEW + address, name: address, detail: 'Not in Featherbase yet. They will be added.' }] : []),
    ]
  }
  function pick(id: string | null) {
    typed.current = ''
    choices.current++
    onChange(!id ? null : id.startsWith(NEW) ? { address: id.slice(NEW.length), name: '' } : { id })
  }
  /** A whole address left in the box is meant: without this it would go, and the ticket would be raised for someone else. */
  async function keepTyped() {
    const address = typed.current.trim()
    if (!isAddress(address)) return
    const mine = ++choices.current
    typed.current = ''
    onChange({ address, name: '' })
    const known = (await people(address).catch(() => [])).find((each) => isTheirs(each.label, address))
    if (known && mine === choices.current) onChange({ id: known.row_id })
  }

  return (
    <>
      <div className="raised-by"
        onInput={(e) => { typed.current = (e.target as HTMLInputElement).value }}
        onKeyDown={(e: KeyboardEvent) => {
          // Enter with words in the box is done with the box: it never sends the form with half a name written.
          if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement) || !typed.current.trim()) return
          e.preventDefault()
          e.target.blur()
        }}
        onBlur={(e: FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget)) void keepTyped() }}>
        <label htmlFor={box}><span>{title}</span></label>
        <div className="platform-part">
          <PersonPicker name="raiser" label={title} placeholder="Name or email address" floating pickOnly find={find}
            value={chosen ? NEW + chosen.address : value && 'id' in value ? value.id : null} onChange={pick}
            {...(chosen ? { valueLabel: chosen.address, ends: null } : {})}
            inputProps={{ id: box, required: true, 'aria-describedby': chosen ? `${box}-new` : undefined }} />
        </div>
        {chosen && <p className="fine" id={`${box}-new`} role="status">Not in Featherbase yet. They will be added. They cannot sign in until an administrator lets them.</p>}
      </div>
      {chosen && (
        <Label title="Their Name (Optional)">
          <input value={chosen.name} maxLength={140} onChange={(e) => onChange({ ...chosen, name: e.target.value })} />
        </Label>
      )}
    </>
  )
}
