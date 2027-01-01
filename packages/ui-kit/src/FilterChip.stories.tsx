import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, fn, userEvent, within } from 'storybook/test'
import { FilterChip } from './FilterChip'

/**
 * One filter that is on, as a chip that reads as a sentence ("Store: Lakeside") with a ✕ that takes it off. `name` says
 * which filter the ✕ removes, for a screen reader. Use it above a list a person has narrowed.
 */
const meta = {
  title: 'Shop floor/FilterChip',
  component: FilterChip,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { name: 'Store', children: 'Store: Lakeside', onRemove: fn() },
} satisfies Meta<typeof FilterChip>
export default meta
type Story = StoryObj<typeof meta>

export const Active: Story = {
  play: async ({ args, canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole('button', { name: 'Remove Store filter' }))
    await expect(args.onRemove).toHaveBeenCalledOnce()
  },
}

/** A value picked in Quick Filter reads green, as it does in the panel. */
export const PickedInQuickFilter: Story = { args: { tone: 'picked' } }
