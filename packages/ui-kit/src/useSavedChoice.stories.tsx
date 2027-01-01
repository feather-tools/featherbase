import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { useSavedChoice } from './saved-choice'
import { Segmented } from './Segmented'

const LAYOUTS = ['List', 'Table', 'Tiles'] as const

function Shelves() {
  const [layout, setLayout] = useSavedChoice('shelves.layout', 'List', { valid: LAYOUTS })
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <Segmented label="Show as" options={LAYOUTS.map((value) => ({ value, label: value }))} value={layout} onChange={setLayout} />
      <p>The shelves are shown as: <b>{layout}</b></p>
    </div>
  )
}

/**
 * A choice the page remembers for the person, on every device. Use it like `useState`, with a name and a start value:
 *
 * ```
 * const LAYOUTS = ['List', 'Table', 'Tiles'] as const
 * const [layout, setLayout, known] = useSavedChoice('shelves.layout', 'List', { valid: LAYOUTS })
 * ```
 *
 * It works the same on any app's page and in the Admin, with nothing to declare. Two apps may use the same name.
 *
 * - `valid` says what the page can show: the values, or a test of one. Anything else kept is left aside for the start
 *   value. With a list, a value that is not in it does not compile.
 * - `per` keeps one for each list or record: `{ per: table }`. It is for small values, such as a width or a layout: the
 *   values for all records share 8 KB, and the ones saved longest ago make room.
 * - The setter takes a value, a function of the value before, or `null` to go back to the start value.
 * - Only the setter saves. A value from the page's address is shown, not saved: `const layout = fromTheAddress ?? saved`.
 * - `known` is false only in a browser that has not seen the person's choices, until the answer is there. Most pages need
 *   not look at it: they show the start value, then the choice. Wait for it before doing something that can't be taken
 *   back a moment later: asking a question the person may have turned down, opening the place they were last at, or
 *   loading a lot for a start value they may not use.
 * - Call the setter as often as you like, also while something is dragged: it is saved once it has come to rest.
 *
 * Not for what the person typed and has not sent, nor for data others should see. Here, with no app, it is ordinary state.
 */
const meta = { title: 'Platform/useSavedChoice', tags: ['autodocs'], render: () => <Shelves /> } satisfies Meta
export default meta
type Story = StoryObj

/** `const [layout, setLayout] = useSavedChoice('shelves.layout', 'List', { valid: LAYOUTS })`: like `useState`, and the choice follows the person to every device. */
export const Layout: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Tiles' }))
    await expect(canvas.getByText('Tiles', { selector: 'b' })).toBeVisible()
  },
}
