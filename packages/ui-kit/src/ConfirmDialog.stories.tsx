import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Button } from './Button'
import { ConfirmDialog, type ConfirmDialogProps } from './ConfirmDialog'
import { TextInput } from './Field'

type Args = Partial<ConfirmDialogProps>

/** A page with a button that asks the question; what was answered is said beside it. */
function Asks(args: Args) {
  const [open, setOpen] = useState(false)
  const [answer, setAnswer] = useState('Not asked yet')
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <TextInput aria-label="A field on the page behind" defaultValue="The page behind" />
      <Button onClick={() => setOpen(true)}>Go to another page</Button>
      <p className="text-sm text-ink-muted" data-testid="answer">{answer}</p>
      <ConfirmDialog
        title="Leave without saving?" body="Your changes to this form haven't been saved." cancel="Stay" confirm="Leave without saving"
        testId="question" {...args} open={open}
        onCancel={() => { setOpen(false); setAnswer('Stayed') }}
        onConfirm={() => { setOpen(false); setAnswer('Left') }} />
    </div>
  )
}

/**
 * ConfirmDialog: a question that must be answered before anything else ("Leave without saving?", "Delete 3 rows?").
 * It holds the keyboard until it is answered, Escape and a click outside mean the safe answer, and the focus goes
 * back to where it was. Use it for every yes-or-no question; never build a window by hand. The kit's first part on
 * shadcn/ui (#1991).
 */
const meta = {
  title: 'Shop floor/ConfirmDialog',
  component: Asks,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Asks>
export default meta
type Story = StoryObj<typeof meta>

/** The real Tab key, where this story runs as a test (Chromium, under Vitest). Storybook's own page has only an
 *  imitation, which works out the next control itself and cannot see into a shadow root: there, null. */
const realKeys = () => import('vitest/browser').then((browser) => browser.userEvent, () => null)

const opener = (root: HTMLElement) => within(root).getByRole('button', { name: 'Go to another page' })
const question = (root: HTMLElement) => within(root).findByRole('alertdialog', { name: 'Leave without saving?' })

/** The question, asked. */
export const Asked: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const window = await question(canvasElement)
    await expect(window).toHaveAccessibleDescription("Your changes to this form haven't been saved.")
  },
}

/** Where nothing is lost, the answer that goes ahead is the page's primary action. */
export const NothingLost: Story = {
  args: { title: 'Send the order now?', body: 'The supplier gets it at once.', cancel: 'Not yet', confirm: 'Send', tone: 'primary' },
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    await expect(await within(canvasElement).findByRole('alertdialog', { name: 'Send the order now?' })).toBeVisible()
  },
}

/** While the answer is carried out both buttons wait, and Escape does nothing. */
export const Busy: Story = {
  args: { title: 'Delete 3 rows?', body: 'The selected rows will be permanently deleted. This cannot be undone.', cancel: 'Cancel', confirm: 'Delete', busy: true, busyWords: 'Deleting…' },
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const window = await within(canvasElement).findByRole('alertdialog', { name: 'Delete 3 rows?' })
    await expect(within(window).getByRole('button', { name: 'Deleting…' })).toBeDisabled()
    await userEvent.keyboard('{Escape}')
    await expect(window).toBeVisible()
  },
}

/** Refused for good, with another way out: what was refused is no longer offered. */
export const Refused: Story = {
  args: { title: 'Delete Shelf 1?', body: undefined, problem: 'Shelf 1 has history, so it cannot be deleted. Retire it instead.', problemTone: 'plain', cancel: 'Cancel', confirm: undefined,
    others: [{ words: 'Retire Instead', tone: 'primary', onChoose: () => {} }] },
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const window = await within(canvasElement).findByRole('alertdialog', { name: 'Delete Shelf 1?' })
    await expect(within(window).getByRole('alert')).toHaveTextContent('Retire it instead.')
    await waitFor(() => expect(within(window).getByRole('button', { name: 'Cancel' })).toHaveFocus())
    await expect(within(window).queryByRole('button', { name: 'Delete' })).toBeNull()
  },
}

/** Items 1 to 5 of #1991: the focus starts on the safe answer, Tab and Shift+Tab stay inside, Escape means the safe
 *  answer wherever the focus is, a click outside does too, and the focus goes back to where it was. */
export const HoldsTheKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const go = opener(canvasElement)
    await userEvent.click(go)
    const window = await question(canvasElement)
    const stay = within(window).getByRole('button', { name: 'Stay' })
    await waitFor(() => expect(stay).toHaveFocus())
    for (let i = 0; i < 5; i++) {
      await userEvent.tab()
      await expect(window.contains(document.activeElement), `Tab ${i + 1} stays inside`).toBe(true)
    }
    for (let i = 0; i < 5; i++) {
      await userEvent.tab({ shift: true })
      await expect(window.contains(document.activeElement), `Shift+Tab ${i + 1} stays inside`).toBe(true)
    }
    // Escape, with the focus nowhere in the window.
    ;(document.activeElement as HTMLElement).blur()
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(canvasElement).queryByRole('alertdialog')).toBeNull())
    await expect(within(canvasElement).getByTestId('answer')).toHaveTextContent('Stayed')
    await waitFor(() => expect(go).toHaveFocus())
    // A click outside the window.
    await userEvent.click(go)
    const again = await question(canvasElement)
    await userEvent.click(again.parentElement!)
    await waitFor(() => expect(within(canvasElement).queryByRole('alertdialog')).toBeNull())
    await waitFor(() => expect(go).toHaveFocus())
    // The answer that goes ahead.
    await userEvent.click(go)
    await userEvent.click(within(await question(canvasElement)).getByRole('button', { name: 'Leave without saving' }))
    await expect(within(canvasElement).getByTestId('answer')).toHaveTextContent('Left')
  },
}

/** A page whose heading is pinned above everything, with an app's frame beside it: both far above any z-index the
 *  window could have. */
function UnderPinnedThings(args: Args) {
  return (
    <div className="h-[200vh]">
      <header data-testid="pinned" className="sticky top-0 z-[2147483647] bg-surface p-3 text-sm font-semibold text-ink shadow-panel">A pinned heading, over everything</header>
      <iframe data-testid="frame" title="An app's frame" srcDoc="<p>An app's frame</p>" className="fixed right-4 top-16 z-[2147483647] h-40 w-64 bg-surface" />
      <Asks {...args} />
    </div>
  )
}

/** Item 10 of #1991: the window is over a pinned heading and an app's frame, whatever their z-index, and the page
 *  behind does not scroll. */
export const OverPinnedHeadingsAndFrames: Story = {
  render: (args) => <UnderPinnedThings {...args} />,
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const cover = (await question(canvasElement)).parentElement!
    const topmostAt = (el: Element) => {
      const box = el.getBoundingClientRect()
      return document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
    }
    await expect(cover.contains(topmostAt(within(canvasElement).getByTestId('pinned'))), 'over the pinned heading').toBe(true)
    await expect(cover.contains(topmostAt(within(canvasElement).getByTestId('frame'))), "over the app's frame").toBe(true)
    const scrolls = [document.documentElement, document.body].map((el) => getComputedStyle(el).overflowY)
    await expect(scrolls, 'the page behind does not scroll').toContain('hidden')
  },
}

/** The page inside a shadow root, as the top bar, the sidebar and an open record are: the document's styles are
 *  copied in, as the bar carries the platform's stylesheet. */
function InShadow(args: Args) {
  const host = useRef<HTMLDivElement>(null)
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    const shadow = host.current!.shadowRoot ?? host.current!.attachShadow({ mode: 'open' })
    const style = document.createElement('style')
    style.textContent = [...document.styleSheets].flatMap((sheet) => { try { return [...sheet.cssRules].map((rule) => rule.cssText) } catch { return [] } }).join('\n')
    const inside = document.createElement('div')
    inside.className = 'font-sans text-ink'
    shadow.replaceChildren(style, inside)
    setRoot(inside)
  }, [])
  return <div ref={host} data-testid="shadow-host">{root && createPortal(<Asks {...args} />, root)}</div>
}

/** Item 9 of #1991: inside a shadow root the window is still drawn in the platform's look, and holds the keyboard. */
export const InsideAShadowRoot: Story = {
  render: (args) => <InShadow {...args} />,
  play: async ({ canvasElement }) => {
    const shadow = await waitFor(() => {
      const found = within(canvasElement).getByTestId('shadow-host').shadowRoot?.querySelector<HTMLElement>('div')
      if (!found?.querySelector('button')) throw new Error('the page inside the shadow root is not drawn yet')
      return found
    })
    const root = shadow.getRootNode() as ShadowRoot
    const go = opener(shadow)
    await userEvent.click(go)
    const window = await question(shadow)
    // Drawn inside the shadow root, where the styles are: a raised card, not bare text at the end of <body>.
    await expect(root.contains(window)).toBe(true)
    await expect(getComputedStyle(window).boxShadow).not.toBe('none')
    await expect(getComputedStyle(window).borderTopLeftRadius).toBe('14px')
    await expect(getComputedStyle(window.parentElement!).position).toBe('fixed')
    const stay = within(window).getByRole('button', { name: 'Stay' })
    await waitFor(() => expect(root.activeElement).toBe(stay))
    const keys = await realKeys()
    if (keys) {
      const seen = new Set<string>()
      for (const key of ['{Tab}', '{Tab}', '{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}']) {
        await keys.keyboard(key)
        await expect(window.contains(root.activeElement), `${key} stays inside`).toBe(true)
        seen.add(root.activeElement?.textContent ?? '')
      }
      await expect([...seen].sort()).toEqual(['Leave without saving', 'Stay'])
      await keys.keyboard('{Escape}')
    } else await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(within(shadow).queryByRole('alertdialog')).toBeNull())
    await expect(within(shadow).getByTestId('answer')).toHaveTextContent('Stayed')
    await waitFor(() => expect(root.activeElement).toBe(go))
  },
}
