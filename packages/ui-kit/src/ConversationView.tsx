import { ActionDisclosure } from './ActionDisclosure'
import type { TimeSide } from './ConversationEntry'
import { Segmented } from './Segmented'

// #1793: the one menu for how a record's history is read, so the panel's header stays quiet.

const SHOWS = ['Everything', 'Questions', 'Notes', 'Decisions', 'Files', 'Changes'] as const
export type Shown = (typeof SHOWS)[number]
export const ORDERS = ['Newest first', 'Oldest first'] as const
export const DAYS = ['Open', 'Folded'] as const
export const SIDES = ['Left', 'Right'] as const satisfies readonly TimeSide[]

function Switch<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (T | { value: T; label: string })[]; value: T; onChange: (value: T) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <span aria-hidden className="text-xs text-ink-subtle">{label}</span>
      <Segmented label={label} className="max-w-full flex-wrap" options={options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option))} value={value} onChange={onChange} />
    </div>
  )
}

/** Nobody in particular. */
export const EVERYONE = ''

export function ConversationView({ show, onShow, person, people, onPerson, order, onOrder, days, onDays, side, onSide }: {
  show: Shown; onShow: (show: Shown) => void
  /** Whose entries are shown, of those who have any (#1897). */
  person: string; people: { value: string; label: string }[]; onPerson: (person: string) => void
  order: (typeof ORDERS)[number]; onOrder: (order: (typeof ORDERS)[number]) => void
  days: (typeof DAYS)[number]; onDays: (days: (typeof DAYS)[number]) => void
  side: TimeSide; onSide: (side: TimeSide) => void
}) {
  return (
    <ActionDisclosure label="View">
      <div className="flex flex-col gap-2 p-2">
        <Switch label="Show" options={SHOWS} value={show} onChange={onShow} />
        {(people.length > 1 || person !== EVERYONE) && <Switch label="By" options={[{ value: EVERYONE, label: 'Everyone' }, ...people]} value={person} onChange={onPerson} />}
        <Switch label="Order" options={ORDERS} value={order} onChange={onOrder} />
        <Switch label="Days" options={DAYS} value={days} onChange={onDays} />
        <Switch label="Time" options={SIDES} value={side} onChange={onSide} />
      </div>
    </ActionDisclosure>
  )
}
