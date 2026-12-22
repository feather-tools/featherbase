import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { StarButton } from './StarButton'

const TASKS = ['Buy milk', 'Book the van', 'Send the invoice']

function ToDo() {
  const [starred, setStarred] = useState<string[]>(['Send the invoice'])
  return (
    <ul className="flex flex-col gap-3 text-sm text-ink">
      {TASKS.map((task) => (
        <li key={task} className="flex items-center gap-3">
          <StarButton name={task} on={starred.includes(task)}
            onChange={(on) => setStarred((s) => (on ? [...s, task] : s.filter((t) => t !== task)))} />
          {task}
        </li>
      ))}
    </ul>
  )
}

/** StarButton: a person's own star on a record, on its row in a list and beside the title on its page. */
const meta = {
  title: 'Shop floor/StarButton',
  component: StarButton,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { name: 'Buy milk', on: false },
} satisfies Meta<typeof StarButton>
export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = {}
export const On: Story = { args: { on: true } }
export const BesideATitle: Story = { args: { on: true, size: 'title' } }
export const NotKnownYet: Story = { args: { disabled: true } }
export const InAList: Story = {
  render: () => <ToDo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const milk = canvas.getByRole('button', { name: 'Star: Buy milk' })
    await userEvent.click(milk)
    await expect(milk).toHaveAttribute('aria-pressed', 'true')
    milk.focus()
    await userEvent.keyboard(' ')
    await expect(milk).toHaveAttribute('aria-pressed', 'false')
  },
}
