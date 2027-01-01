import type { Meta, StoryObj } from '@storybook/react-vite'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { expect, userEvent, waitFor, within } from 'storybook/test'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { Dialog, type DialogProps } from './Dialog'
import { Field, TextInput } from './Field'
import { LookOnly, Writes } from './LookOnly'
import { OPEN_WINDOW } from './open-window'

type Args = Partial<DialogProps>

/** A page with a button that opens the window; what came of it is said beside it. */
function Opens(args: Args) {
  const [open, setOpen] = useState(false)
  const [said, setSaid] = useState('Not opened yet')
  const close = (words: string) => { setOpen(false); setSaid(words) }
  return (
    <div className="flex flex-col items-start gap-3 p-4">
      <TextInput aria-label="A field on the page behind" defaultValue="The page behind" />
      <Button onClick={() => setOpen(true)}>Rename the shelf</Button>
      <p className="text-sm text-ink-muted" data-testid="said">{said}</p>
      <Dialog title="Rename Shelf 1" body="Its rows, history and links move to the new name." testId="window"
        actions={<><Button onClick={() => close('Left as it was')}>Cancel</Button><Button variant="primary" type="submit">Rename</Button></>}
        {...args} open={open} onClose={() => close('Left as it was')} onSubmit={() => close('Renamed')}>
        {args.children ?? <Field label="New name"><TextInput defaultValue="Shelf 1" /></Field>}
      </Dialog>
    </div>
  )
}

/**
 * Dialog: a window over the page with content and actions, such as a field and the button that sends it. It holds the
 * keyboard while it is open, Escape and a click outside leave it, and the focus goes back to where it was. For a
 * question with two answers use ConfirmDialog; never build a window by hand. On shadcn/ui (#2017).
 */
const meta = {
  title: 'Shop floor/Dialog',
  component: Opens,
  tags: ['autodocs'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof Opens>
export default meta
type Story = StoryObj<typeof meta>

const opener = (root: HTMLElement) => within(root).getByRole('button', { name: 'Rename the shelf' })
const opened = (root: HTMLElement) => within(root).findByRole('dialog', { name: 'Rename Shelf 1' })
const gone = (root: HTMLElement) => waitFor(() => expect(within(root).queryByRole('dialog')).toBeNull())
/** The real Tab key, where this story runs as a test (ConfirmDialog.stories.tsx says why). */
const realKeys = () => import('vitest/browser').then((browser) => browser.userEvent, () => null)

/** Open, with the focus on its field. */
export const Open: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const window = await opened(canvasElement)
    await expect(window).toHaveAccessibleDescription('Its rows, history and links move to the new name.')
    await waitFor(() => expect(within(window).getByLabelText('New name')).toHaveFocus())
  },
}

/** Refused: the window stays open and says why. */
export const Refused: Story = {
  args: { problem: 'Shelf 2 is already the name of another shelf.' },
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    await expect(within(await opened(canvasElement)).getByRole('alert')).toHaveTextContent('Shelf 2 is already the name of another shelf.')
  },
}

/** More than the page is tall: the window stays on the page and scrolls inside itself. */
export const TallerThanThePage: Story = {
  args: { children: <ul className="mb-3 text-sm">{Array.from({ length: 80 }, (_, i) => <li key={i}>Row {i + 1}</li>)}</ul> },
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const box = (await opened(canvasElement)).getBoundingClientRect()
    await expect(box.top).toBeGreaterThanOrEqual(0)
    await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight)
  },
}

/** Items 1 to 5 of #2017: Tab and Shift+Tab stay inside, Escape leaves it wherever the focus is, a click outside does
 *  too, and the focus goes back to the button that opened it. */
export const HoldsTheKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const go = opener(canvasElement)
    await userEvent.click(go)
    const window = await opened(canvasElement)
    await waitFor(() => expect(within(window).getByLabelText('New name')).toHaveFocus())
    const keys = await realKeys() ?? userEvent
    for (const key of ['{Tab}', '{Tab}', '{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}', '{Shift>}{Tab}{/Shift}']) {
      await keys.keyboard(key)
      await expect(window.contains(document.activeElement), `${key} stays inside`).toBe(true)
    }
    ;(document.activeElement as HTMLElement).blur()
    await keys.keyboard('{Escape}')
    await gone(canvasElement)
    await expect(within(canvasElement).getByTestId('said')).toHaveTextContent('Left as it was')
    await waitFor(() => expect(go).toHaveFocus())
    await userEvent.click(go)
    await userEvent.click((await opened(canvasElement)).parentElement!)
    await gone(canvasElement)
    await waitFor(() => expect(go).toHaveFocus())
    await userEvent.click(go)
    await userEvent.type(within(await opened(canvasElement)).getByLabelText('New name'), '{Enter}')
    await expect(within(canvasElement).getByTestId('said')).toHaveTextContent('Renamed')
  },
}

/** The page inside a shadow root, as the top bar and an open record are. */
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
  return <div ref={host} data-testid="shadow-host">{root && createPortal(<Opens {...args} />, root)}</div>
}

/** Inside a shadow root it keeps the platform's look, the keyboard, its first field and its way back. */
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
    const window = await opened(shadow)
    await expect(getComputedStyle(window).borderTopLeftRadius).toBe('14px')
    await waitFor(() => expect(root.activeElement).toBe(within(window).getByLabelText('New name')))
    const keys = await realKeys()
    for (const key of keys ? ['{Tab}', '{Tab}', '{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}'] : []) {
      await keys!.keyboard(key)
      await expect(window.contains(root.activeElement), `${key} stays inside`).toBe(true)
    }
    await userEvent.click(window.parentElement!)
    await gone(shadow)
    await waitFor(() => expect(root.activeElement).toBe(go))
  },
}

/** While a tester views as someone, a button of an open window that would change something opens the "viewing only"
 *  window over it. That one has the keyboard, and closing it leaves the first open. */
export const ViewingOnlyOverIt: Story = {
  render: (args) => (
    <>
      <LookOnly viewing={{ lookOnly: true, mayAct: false, person: 'P-ASHA', name: 'Asha Made-Up' }} />
      <Opens {...args} children={<p className="mb-3 text-sm">Shelf 1 has 12 boxes.</p>} actions={<Writes><Button>Empty it</Button></Writes>} />
    </>
  ),
  play: async ({ canvasElement }) => {
    await userEvent.click(opener(canvasElement))
    const under = await opened(canvasElement)
    await userEvent.click(within(under).getByRole('button', { name: 'Empty it' }))
    const over = await within(canvasElement).findByRole('dialog', { name: /for viewing only/ })
    const ok = within(over).getByRole('button', { name: 'OK' })
    await waitFor(() => expect(ok).toHaveFocus())
    const keys = await realKeys() ?? userEvent
    for (const key of ['{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}']) {
      await keys.keyboard(key)
      await expect(over.contains(document.activeElement), `${key} stays in the window on top`).toBe(true)
    }
    await keys.keyboard('{Escape}')
    await waitFor(() => expect(over).not.toBeInTheDocument())
    await expect(under).toBeVisible()
  },
}

/** A part of a page that can hold the focus itself, as a record pane does, with a window whose answer takes a moment and
 *  is then refused. */
function Refuses({ question }: { question: boolean }) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string>()
  const send = () => { setProblem(undefined); setBusy(true) }
  const close = () => setOpen(false)
  return (
    <section tabIndex={-1} aria-label="Shelf 1" className="flex flex-col items-start gap-3 p-4">
      <TextInput aria-label="A field on the page behind" defaultValue="The page behind" />
      <Button onClick={() => setOpen(true)}>Rename the shelf</Button>
      <button type="button" hidden={!busy} data-testid="refuse" onClick={() => { setBusy(false); setProblem('Shelf 1 is being counted.') }}>The server refuses</button>
      {question
        ? <ConfirmDialog open={open} title="Rename Shelf 1" body="Its rows move with it." cancel="Cancel" confirm="Rename" busy={busy} busyWords="Renaming…" problem={problem} onCancel={close} onConfirm={send} />
        : <Dialog open={open} title="Rename Shelf 1" body="Its rows move with it." busy={busy} problem={problem} onClose={close}
            actions={<><Button disabled={busy} onClick={close}>Cancel</Button><Button disabled={busy} variant="primary" onClick={send}>Rename</Button></>} />}
    </section>
  )
}

const staysThroughARefusal: Story['play'] = async ({ canvasElement }) => {
  const page = within(canvasElement)
  const go = opener(canvasElement)
  await userEvent.click(go)
  const window = await waitFor(() => canvasElement.querySelector<HTMLElement>(OPEN_WINDOW) ?? Promise.reject(new Error('not open yet')))
  const keys = await realKeys() ?? userEvent
  within(window).getByRole('button', { name: 'Rename' }).focus()
  await keys.keyboard('{Enter}')
  for (const key of ['{Tab}', '{Tab}', '{Tab}', '{Shift>}{Tab}{/Shift}', '{Escape}', '{Tab}']) {
    await keys.keyboard(key)
    await expect(window.contains(document.activeElement), `${key} while it is carried out`).toBe(true)
  }
  page.getByTestId('refuse').click()
  await expect(await within(window).findByRole('alert')).toHaveTextContent('Shelf 1 is being counted.')
  await expect(window.contains(document.activeElement), 'after the refusal').toBe(true)
  await keys.keyboard('{Escape}')
  await waitFor(() => expect(window).not.toBeInTheDocument())
  await waitFor(() => expect(go).toHaveFocus())
}

/** While its action is carried out every button is off, and the focus waits on the window; refused, it is still there. */
export const WaitsAndIsRefused: Story = { render: () => <Refuses question={false} />, play: staysThroughARefusal }
/** The same for a question (ConfirmDialog). */
export const AQuestionWaitsAndIsRefused: Story = { render: () => <Refuses question />, play: staysThroughARefusal }

/** A click outside closes a window opened from a part of a page that can hold the focus itself, and the focus still goes
 *  back to the button, not to that part. */
export const InsideAFocusablePart: Story = {
  render: () => <Refuses question={false} />,
  play: async ({ canvasElement }) => {
    const go = opener(canvasElement)
    await userEvent.click(go)
    await userEvent.click((await opened(canvasElement)).parentElement!)
    await gone(canvasElement)
    await waitFor(() => expect(go).toHaveFocus())
  },
}
