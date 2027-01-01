import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { Chip, chipHue, statusHue } from './Chip'

/**
 * A short value as a tinted pill, in a list cell or beside a title. For a category take the tint from its name,
 * `chipHue(value)`, so it has the same colour on every page. For a Status column use `statusHue(value)` with `dot`:
 * green is live, amber not yet, grey finished, and null is a word that is none of these. Red is for a data problem.
 * For a tone a page chooses itself ("Overdue"), use `StatusPill`; for one a person presses, `ChoiceChip` or `ChipButton`.
 */
const meta = {
  title: 'Shop floor/Chip',
  component: Chip,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { hue: chipHue('Footwear'), children: 'Footwear' },
} satisfies Meta<typeof Chip>
export default meta
type Story = StoryObj<typeof meta>

export const Category: Story = {
  render: () => <Chip hue={chipHue('Footwear')}>Footwear</Chip>,
}

export const Status: Story = {
  render: () => <Chip hue={statusHue('In progress') ?? 'grey'} dot>In progress</Chip>,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('In progress')).toHaveAttribute('data-chip', 'green')
  },
}

/** In Compact Rows the chip is smaller and its dot goes. */
export const Compact: Story = {
  render: () => <Chip hue={statusHue('Draft') ?? 'grey'} dot compact>Draft</Chip>,
}
