import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Button } from './Button'
import { LookOnly, Writes } from './LookOnly'

/**
 * The View as guard (#1539). While a tester views as someone, the page is for looking only: `LookOnly` draws the
 * line above the page and, when a control inside a `Writes` part is pressed, explains instead of letting it work.
 * It reads `/api/view_as` itself; a story passes its own `viewing`. Made-up people.
 */
const meta = {
  title: 'Shop floor/LookOnly',
  component: LookOnly,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { viewing: { lookOnly: true, mayAct: true, person: 'P-ASHA', name: 'Asha Made-Up' }, act: async () => {} },
  render: args => (
    <div className="flex flex-col gap-3">
      <LookOnly {...args} />
      <p className="text-sm">Order O-1, 12 boxes.</p>
      <Writes><Button>Approve the order</Button></Writes>
    </div>
  ),
} satisfies Meta<typeof LookOnly>
export default meta
type Story = StoryObj<typeof meta>

/** A tester who may act as the person: the line offers Act as, and a write control explains. */
export const ViewingOnly: Story = {
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await expect(page.getByText(/Viewing only/)).toBeVisible()
    await userEvent.click(page.getByRole('button', { name: 'Approve the order' }))
    await expect(within(document.body).getByRole('dialog')).toBeVisible()
  },
}

/** The window holds the keyboard; Escape and a click outside close it, and the focus goes back to the control pressed. */
export const HoldsTheKeyboard: Story = {
  render: (args) => (
    <section tabIndex={-1} aria-label="Order O-1" className="flex flex-col gap-3">
      <LookOnly {...args} />
      <Writes><Button>Approve the order</Button></Writes>
      <div className="bg-raised" data-testid="raised" />
    </section>
  ),
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    const go = page.getByRole('button', { name: 'Approve the order' })
    const keys = await import('vitest/browser').then((browser) => browser.userEvent, () => userEvent)
    for (const leave of [() => keys.keyboard('{Escape}'), () => userEvent.click(page.getByRole('dialog').parentElement!)]) {
      await userEvent.click(go)
      const window = await page.findByRole('dialog')
      await expect(getComputedStyle(window).backgroundColor, 'raised, as every window is').toBe(getComputedStyle(page.getByTestId('raised')).backgroundColor)
      await waitFor(() => expect(within(window).getByRole('button', { name: 'Act as Asha Made-Up' })).toHaveFocus())
      for (const key of ['{Tab}', '{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}']) {
        await keys.keyboard(key)
        await expect(window.contains(document.activeElement), `${key} stays inside`).toBe(true)
      }
      await leave()
      await waitFor(() => expect(window).not.toBeInTheDocument())
      await waitFor(() => expect(go).toHaveFocus())
    }
  },
}

/** A tester who may only view: no Act as is offered. */
export const MayOnlyView: Story = { args: { viewing: { lookOnly: true, mayAct: false, person: 'P-ASHA', name: 'Asha Made-Up' } } }

/** Nobody is viewed: no line, and the button works. */
export const NotViewing: Story = {
  args: { viewing: { lookOnly: false, mayAct: false } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByText(/Viewing only/)).toBeNull()
  },
}
