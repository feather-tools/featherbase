import type { Meta, StoryObj } from '@storybook/react-vite'
import { useId, useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { columnControls } from './column-controls'
import { ColumnControl } from './ColumnField'
import type { ControlRegistry, EditControlProps, KitColumn } from './control-registry'
import { labelClasses } from './Field'
import { Segmented } from './Segmented'

// A made-up Table of visits.
const KIND: KitColumn = { column_name: 'kind', label: 'Kind', column_type: 'Choice', choices: 'Inspection\nRepair\nDelivery' }
const VISIT: [KitColumn, unknown][] = [
  [{ column_name: 'title', label: 'Title', column_type: 'Data' }, 'North Yard gate'],
  [KIND, 'Repair'],
  [{ column_name: 'visit_date', label: 'Date', column_type: 'Date' }, '2026-12-24'],
  [{ column_name: 'hours', label: 'Hours', column_type: 'Float' }, 1.5],
  [{ column_name: 'done', label: 'Done', column_type: 'Check' }, true],
  [{ column_name: 'notes', label: 'Notes', column_type: 'Long Text' }, 'The hinge was loose.'],
]

/** A control of a page's own: every choice at once, for a column with few of them. */
function AllChoices({ column, value, onChange }: EditControlProps) {
  const options = (column.choices ?? '').split('\n').map((choice) => ({ value: choice, label: choice }))
  return <Segmented label={column.label ?? column.column_name} options={options} value={String(value ?? '')} onChange={onChange} />
}
// Made once, outside any component.
const withAllChoices = columnControls.extend({ Choice: { edit: AllChoices } })

function Held({ column, start, controls }: { column: KitColumn; start: unknown; controls?: ControlRegistry }) {
  const [value, setValue] = useState(start), id = useId()
  return (
    <div>
      <label htmlFor={id} className={labelClasses()}>{column.label}</label>
      <ColumnControl table="visits.visit" column={column} value={value} onChange={setValue} inputProps={{ id }} controls={controls} />
    </div>
  )
}

const Visit = ({ controls }: { controls?: ControlRegistry }) =>
  <div className="grid max-w-sm gap-4">{VISIT.map(([column, start]) => <Held key={column.column_name} column={column} start={start} controls={controls} />)}</div>

/**
 * The control for a column, looked up by the column's type in one registry, `columnControls`. An entry says what draws
 * that type in each place:
 *
 * - `edit`: in a form.
 * - `readOnly`: in a form, for a column nobody may change. Left out, it is `edit`, switched off.
 * - `cell`: in a list.
 * - `filter`: the value box of a list's Add filter, for a condition.
 * - `wide` and `formatted`: whether it takes the form's whole width, and whether the value is also written under it.
 *
 * To draw a type your own way, lay your control over the kit's and hand the result to `ColumnControl`:
 *
 * ```tsx
 * const controls = columnControls.extend({ Choice: { edit: AllChoices } })
 *
 * <ColumnControl table="visits.visit" column={column} value={value} onChange={setValue} controls={controls} />
 * ```
 *
 * Only `edit` takes effect from a page's layer today: `ColumnControl` reads nothing else of it, and `ColumnField`,
 * `TableForm` and `TableList` take no layer.
 *
 * What an entry leaves out stays as it was, and so does every other type. The layer is the page's own: the Admin and
 * other apps go on drawing what they did. Make it once, outside your component, or the control is drawn anew and loses
 * the person's place at every key. A control spreads `inputProps` on its box, which carry its id, what describes it and
 * whether it is switched off.
 */
const meta = { title: 'Platform/ColumnControl', component: ColumnControl, tags: ['autodocs'], render: () => <Visit /> } satisfies Meta<typeof ColumnControl>
export default meta
// Each story draws a whole visit, and keeps what is changed.
type Story = StoryObj

export const TheKitsControls: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('combobox', { name: 'Kind' })).toHaveValue('Repair')
    await expect(canvas.getByRole('checkbox', { name: 'Done' })).toBeChecked()
  },
}

export const APagesOwnControl: Story = {
  render: () => <Visit controls={withAllChoices} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), kind = within(canvas.getByRole('group', { name: 'Kind' }))
    await userEvent.click(kind.getByRole('button', { name: 'Delivery' }))
    await expect(kind.getByRole('button', { name: 'Delivery' })).toHaveAttribute('aria-pressed', 'true')
    // Every other type is still the kit's.
    await expect(canvas.getByRole('spinbutton', { name: 'Hours' })).toHaveValue(1.5)
  },
}
