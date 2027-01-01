import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useState } from 'react'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { inputClasses } from './Field'
import { menuItemClasses } from './Menu'
import { anchorOf, PickMenu } from './record-list/PickMenu'
import type { Anchor } from './record-list/types'

/** A button in a corner of the window, whose menu gets its choices a moment after it has opened. */
function Late({ count = 8, floats = false }: { count?: number; /** The choices float under the box, as a person picker's do. */ floats?: boolean }) {
  const [anchor, setAnchor] = useState<Anchor | null>(null), [people, setPeople] = useState<string[]>([])
  useEffect(() => {
    if (!anchor) return
    const timer = setTimeout(() => setPeople(Array.from({ length: count }, (_, i) => `Person ${i + 1}`)), 150)
    return () => clearTimeout(timer)
  }, [anchor, count])
  return (
    <div className="min-h-screen">
      <button type="button" className="fixed right-4 bottom-4 cursor-pointer" onClick={(e) => setAnchor(anchorOf(e.currentTarget))}>Assign To</button>
      {anchor && <PickMenu anchor={anchor} label="Find a person" onClose={() => setAnchor(null)}>
        <div className="relative">
          <input autoFocus aria-label="Find a person" className={inputClasses('w-full')} />
          {people.length > 0 && <div className={floats ? 'absolute z-10 mt-1 w-full bg-raised' : 'mt-1'}>
            {people.map((name) => <button key={name} type="button" className={menuItemClasses()}>{name}</button>)}</div>}
        </div>
      </PickMenu>}
    </div>
  )
}

/** Whether a person can see and press it: it is inside the window, and nothing lies over it. */
function reached(element: HTMLElement) {
  const { left, top, right, bottom } = element.getBoundingClientRect()
  return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight && element.contains(document.elementFromPoint((left + right) / 2, (top + bottom) / 2))
}
async function openAndType(element: HTMLElement) {
  const canvas = within(element), user = userEvent.setup()
  await user.click(canvas.getByRole('button', { name: 'Assign To' }))
  await user.type(canvas.getByRole('textbox'), 'Per')
  const typed = () => { expect(canvas.getByRole('textbox')).toHaveValue('Per'); expect(canvas.getByRole('textbox')).toHaveFocus() }
  return { typed, people: await canvas.findAllByRole('button', { name: /^Person/ }) }
}
const allReached = (people: HTMLElement[]) => waitFor(() => expect(people.filter((person) => !reached(person)).map((person) => person.textContent)).toEqual([]))

/**
 * A small box opened from a button, a row or a card (`anchor`). It stays inside the window: when its choices come late it
 * moves up, and what is taller than the window scrolls. What has been typed in it stays, and so does the focus.
 */
const meta = { title: 'Overlays/PickMenu', component: PickMenu, parameters: { layout: 'fullscreen' }, render: () => <Late /> } satisfies Meta<typeof PickMenu>
export default meta
// Each story draws a button that opens the menu.
type Story = StoryObj

/** Opened low at the right edge, before its choices are there. */
export const ChoicesComeLate: Story = {
  play: async ({ canvasElement }) => {
    const { people, typed } = await openAndType(canvasElement)
    await allReached(people)
    typed()
  },
}

/** The same for choices that float under the box. */
export const FloatingChoicesComeLate: Story = { render: () => <Late floats />, play: ChoicesComeLate.play }

/** More choices than the window is tall: each can be scrolled to. */
export const TallerThanTheWindow: Story = {
  render: () => <Late count={40} floats />,
  play: async ({ canvasElement }) => {
    const { people, typed } = await openAndType(canvasElement)
    for (const person of [people[39]!, people[0]!]) {
      person.scrollIntoView({ block: 'nearest' })
      await allReached([person])
    }
    typed()
  },
}

/** The window gets smaller while it is open. */
export const WindowGetsSmaller: Story = {
  play: async ({ canvasElement }) => {
    // A story is drawn in a frame, whose size is its window's.
    const frame = window.frameElement as HTMLElement, was = frame.style.cssText
    const { people, typed } = await openAndType(canvasElement)
    try {
      frame.style.setProperty('width', '700px', 'important')
      frame.style.setProperty('height', '420px', 'important')
      await waitFor(() => expect([window.innerWidth, window.innerHeight]).toEqual([700, 420]))
      await allReached(people)
      typed()
    } finally { frame.style.cssText = was }
  },
}
