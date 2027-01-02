import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { EmptyState } from './EmptyState'
import { NotInKit, PrototypeFrame, usePrototypeRows } from './Prototype'

const VISITS = ['Lakeside', 'Hill Road', 'Riverside']
function Visits() {
  const rows = usePrototypeRows(VISITS)
  if (!rows.length) return <EmptyState title="No visits planned" action={null} />
  return <ul className="m-0 p-4">{rows.map((row) => <li key={row}>{row}</li>)}</ul>
}

/**
 * For prototypes only, never a built screen. A prototype is a page in a real local Featherbase, made of the kit's
 * parts with made-up rows: start one with `pnpm prototype <name>` (docs/GETTING-STARTED.md, "Prototype a screen").
 * `PrototypeFrame` is put around it for you: the strip that says it is a prototype and switches between the states
 * a screen is agreed in. Give the screen its rows through `usePrototypeRows`, so Empty shows its empty state.
 * Put `NotInKit` around anything the kit does not have yet, built from the nearest parts it has.
 */
const meta = {
  title: 'Prototypes/PrototypeFrame',
  component: PrototypeFrame,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
  args: { name: 'store-visits', children: <Visits /> },
  decorators: [(Story) => <div className="h-[22rem]"><Story /></div>],
} satisfies Meta<typeof PrototypeFrame>
export default meta
type Story = StoryObj<typeof meta>

export const States: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText('Lakeside')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Empty' }))
    await expect(page.getByText('No visits planned')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'No Access' }))
    await expect(page.getByText('You can’t open this')).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Failed' }))
    await userEvent.click(page.getByRole('button', { name: 'Try Again' }))
    await expect(page.getByText('Lakeside')).toBeVisible()
  },
}

export const APartNotInTheKit: Story = {
  args: { children: <div className="p-4"><NotInKit part="Route for the day"><p className="m-0 text-sm">Market Street, then Temple View</p></NotInKit></div> },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('Not in the kit yet: Route for the day')).toBeVisible()
  },
}
