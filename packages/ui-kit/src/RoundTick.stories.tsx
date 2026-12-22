import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { RoundTick } from './RoundTick'

const TASKS = ['Buy milk', 'Book the van', 'Send the invoice']

function ToDo() {
  const [done, setDone] = useState<string[]>(['Send the invoice'])
  return (
    <ul className="flex flex-col gap-3 text-sm text-ink">
      {TASKS.map((task) => (
        <li key={task} className="flex items-center gap-3">
          <RoundTick label={`Done: ${task}`} checked={done.includes(task)}
            onChange={(on) => setDone((d) => (on ? [...d, task] : d.filter((t) => t !== task)))} />
          {task}
        </li>
      ))}
    </ul>
  )
}

/**
 * RoundTick: a yes/no changed with one click where the row is listed, such as a task's "Done". Round and green, so it
 * never reads as the square box that picks rows. Greyed when the person may not change it.
 */
const meta = {
  title: 'Shop floor/RoundTick',
  component: RoundTick,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { label: 'Done: Buy milk', checked: false },
} satisfies Meta<typeof RoundTick>
export default meta
type Story = StoryObj<typeof meta>

export const Unticked: Story = {}
export const Ticked: Story = { args: { checked: true } }
export const Greyed: Story = { args: { disabled: true } }
export const GreyedAndTicked: Story = { args: { disabled: true, checked: true } }
export const Saving: Story = { args: { saving: true, checked: true } }
export const InAList: Story = {
  render: () => <ToDo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const milk = canvas.getByRole('checkbox', { name: 'Done: Buy milk' })
    await userEvent.click(milk)
    await expect(milk).toBeChecked()
    milk.focus()
    await userEvent.keyboard(' ')
    await expect(milk).not.toBeChecked()
  },
}
