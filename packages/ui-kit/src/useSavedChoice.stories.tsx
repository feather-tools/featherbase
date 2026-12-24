import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { useSavedChoice } from './saved-choice'
import { Segmented } from './Segmented'

const LAYOUTS = ['List', 'Table', 'Tiles'] as const

function Shelves() {
  const [layout, setLayout] = useSavedChoice<(typeof LAYOUTS)[number]>('shelves.layout', 'List', { valid: LAYOUTS })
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
 * `const [layout, setLayout] = useSavedChoice('shelves.layout', 'List', { valid: LAYOUTS })`
 *
 * It works the same on any app's page and in the Admin, with nothing to declare. Two apps may use the same name.
 *
 * - `valid` says what the page can show: the values, or a test of one. Anything else kept is left aside for the start value.
 * - `per` keeps one for each list or record: `{ per: table }`. The newest fit in 8 KB; the oldest make room.
 * - The setter takes a value, a function of the value before, or `null` to go back to the start value.
 * - Only the setter saves. A value from the page's address is shown, not saved: `const layout = fromTheAddress ?? saved`.
 * - The third thing it gives back is false until a new browser has the answer: wait for it before acting on the choice.
 *
 * Not for what the person typed and has not sent, nor for data others should see. Here, with no app, it is ordinary state.
 */
const meta = { title: 'Platform/useSavedChoice', component: Shelves, tags: ['autodocs'] } satisfies Meta<typeof Shelves>
export default meta
type Story = StoryObj<typeof meta>

export const Layout: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Tiles' }))
    await expect(canvas.getByText('Tiles', { selector: 'b' })).toBeVisible()
  },
}
