import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Field } from './Field'
import { PersonPicker, type FoundRecord } from './RecordPicker'

// Made-up people: one team, two of whom share a name.
const TEAM: FoundRecord[] = [
  { id: 'psn_story00000000000001', name: 'Asha Rao', detail: 'E1 · Cashier at Lakeside' },
  { id: 'psn_story00000000000002', name: 'Asha Rao', detail: 'E2 · Packer at Hillside' },
  { id: 'psn_story00000000000003', name: 'Ben Ortiz', detail: 'E3 · Cashier at Lakeside' },
]
const inTeam = async (typed: string) => (typed.trim().length < 2 ? null : TEAM.filter((each) => each.name.toLowerCase().includes(typed.trim().toLowerCase())))

function TeamPicker() {
  const [person, setPerson] = useState<{ id: string; name?: string } | null>(null)
  return (
    <div className="min-h-64 max-w-sm">
      <Field label="Someone in your team">
        <PersonPicker find={inTeam} pickOnly value={person?.id} valueLabel={person?.name ?? null} onChange={(id, name) => setPerson(id ? { id, name } : null)}
          words={{ start: 'Type at least two letters', none: 'No one in your team matches that' }} />
      </Field>
    </div>
  )
}

/**
 * Finds a person by name or email address, among everyone the platform's search answers. `RecordPicker` does the same
 * for the rows of any Table.
 *
 * A page that offers fewer people gives its own search, `find`. The app's server decides who is found, and `detail` says
 * who each one is. `find` answers null while too little is typed to search by.
 */
const meta = { title: 'Platform/PersonPicker', component: TeamPicker, tags: ['autodocs'] } satisfies Meta<typeof TeamPicker>
export default meta
type Story = StoryObj<typeof meta>

export const AnAppsOwnSearch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement), box = canvas.getByRole('combobox')
    await userEvent.type(box, 'a')
    await canvas.findByText('Type at least two letters')
    await userEvent.type(box, 'sha')
    await canvas.findByText('E2 · Packer at Hillside', { exact: false })
    await userEvent.click(canvas.getAllByTestId('link-option')[0]!)
    await expect(box).toHaveValue('Asha Rao')
  },
}
