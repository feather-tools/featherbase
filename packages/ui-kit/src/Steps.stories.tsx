import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { Steps, type Step } from './Steps'

const FIRST: Step[] = [{ id: 'S-1', name: 'Read the meter', done: true }, { id: 'S-2', name: 'Check the filters', done: false }, { id: 'S-3', name: 'Write down what changed', done: false }]

function OnAPage() {
  const [steps, setSteps] = useState(FIRST)
  return <div className="max-w-xl"><Steps of="C-1" table="Chore" steps={steps} onTick={(step, done) => setSteps((all) => all.map((s) => (s.id === step.id ? { ...s, done } : s)))}
    onAdd={async (names) => { setSteps((all) => [...all, ...names.map((name, i) => ({ id: `S-${all.length + i + 1}`, name, done: false }))]) }}
    after={(step) => step.id === 'S-2' && <span className="text-[13px] text-ink-muted">Asha</span>} /></div>
}

/**
 * Steps: the parts of a piece of work, on its open record. Type one and press Enter; paste several lines for one each.
 * Each is a record of its own, so its name opens it, and `after` says what the app knows of it: a person, a comment.
 */
const meta = {
  title: 'Shop floor/Steps',
  component: Steps,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { of: 'C-1', table: 'Chore', steps: FIRST },
} satisfies Meta<typeof Steps>
export default meta
type Story = StoryObj<typeof meta>

export const OnlyToRead: Story = {}
export const AddingAndTicking: Story = {
  render: () => <OnAPage />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.type(canvas.getByRole('textbox', { name: 'Add A Step' }), 'Lock the store room{Enter}')
    await expect(canvas.getByText('1 of 4')).toBeInTheDocument()
    await userEvent.click(canvas.getByRole('checkbox', { name: 'Done: Lock the store room' }))
    await expect(canvas.getByText('2 of 4')).toBeInTheDocument()
  },
}
export const NoneYet: Story = { args: { steps: [], onAdd: async () => true } }
