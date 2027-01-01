// #2017: the kit's Dialog, a window with content and actions, and what ConfirmDialog gained with it. What only a real
// keyboard and a real layout can show is in e2e/kit-windows.spec.ts and the parts' stories.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useRef, useState } from 'react'
import { expect, test, vi } from 'vitest'
import { Button, ConfirmDialog, Dialog, DrillPane, TextInput, Writes, isWriteControl, questionIsOpen, type DialogProps } from '@featherbase/ui-kit'

/** A page with a button that opens the window. */
function Page({ onClose, ...props }: Partial<DialogProps>) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <TextInput aria-label="On the page behind" />
      <Button onClick={() => setOpen(true)}>Open it</Button>
      <Dialog open={open} title="Rename the shelf" body="Its rows move with it." testId="window"
        actions={<Button onClick={() => setOpen(false)}>Cancel</Button>} {...props} onClose={() => { setOpen(false); onClose?.() }}>
        {props.children ?? <label>New name<TextInput /></label>}
      </Dialog>
    </>
  )
}
const open = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Open it' }))
  return screen.findByRole('dialog', { name: 'Rename the shelf' })
}
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

test('a screen reader is told its title and its sentence, and the focus starts on the first field', async () => {
  render(<Page />)
  const window = await open()
  expect(window).toBe(screen.getByTestId('window'))
  expect(window).toHaveAccessibleDescription('Its rows move with it.')
  await waitFor(() => expect(screen.getByLabelText('New name')).toHaveFocus())
})

test('with no field the focus starts on its first button; a field that opens a list when it is reached waits for the person', async () => {
  const { unmount } = render(<Page children={<p>Nothing to fill in.</p>} />)
  await open()
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  unmount()
  render(<Page children={<input role="combobox" aria-label="Person" aria-expanded="false" aria-controls="none" />} />)
  const window = await open()
  await waitFor(() => expect(window).toHaveFocus())
})

test('a screen may say where the focus starts', async () => {
  function Starts() {
    const main = useRef<HTMLButtonElement>(null)
    return <Dialog open title="Make this the default?" startOn={main} onClose={() => {}} actions={<><Button>Cancel</Button><Button ref={main}>Make Default</Button></>} />
  }
  render(<Starts />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Make Default' })).toHaveFocus())
})

test('Escape closes it wherever the focus is, and the focus goes back to what opened it', async () => {
  const onClose = vi.fn()
  render(<Page onClose={onClose} />)
  await open()
  ;(document.activeElement as HTMLElement | null)?.blur()
  fireEvent.keyDown(document.body, { key: 'Escape' })
  await gone()
  expect(onClose).toHaveBeenCalledTimes(1)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Open it' })).toHaveFocus())
})

test('a click outside closes it; one on its words does not', async () => {
  render(<Page />)
  const window = await open()
  await userEvent.click(screen.getByText('Its rows move with it.'))
  expect(window).toBeInTheDocument()
  await userEvent.click(window.parentElement!)
  await gone()
})

test('while its action is carried out, Escape and a click outside do nothing', async () => {
  const onClose = vi.fn()
  render(<Page busy onClose={onClose} />)
  const window = await open()
  fireEvent.keyDown(window, { key: 'Escape' })
  fireEvent.keyDown(document.body, { key: 'Escape' })
  await userEvent.click(window.parentElement!)
  expect(onClose).not.toHaveBeenCalled()
  expect(window).toBeInTheDocument()
})

test('with onSubmit it is a form: Enter in a field, or its submit button, sends it, and nothing else is sent', async () => {
  const onSubmit = vi.fn()
  const outer = vi.fn((e: { preventDefault: () => void }) => e.preventDefault())
  render(<form onSubmit={outer}><Page onSubmit={onSubmit} actions={<Button type="submit">Rename</Button>} /></form>)
  await open()
  await userEvent.type(screen.getByLabelText('New name'), 'Shelf 2{Enter}')
  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(outer).not.toHaveBeenCalled()
})

test('a refusal is said in the window, and a screen reader is told', async () => {
  render(<Page problem="That name is taken." problemTestId="why" />)
  const window = await open()
  expect(within(window).getByRole('alert')).toHaveTextContent('That name is taken.')
  expect(screen.getByTestId('why')).toHaveTextContent('That name is taken.')
})

test('while it is open a list behind it is told to leave the keys alone', async () => {
  render(<Page />)
  expect(questionIsOpen()).toBe(false)
  await open()
  expect(questionIsOpen()).toBe(true)
  fireEvent.keyDown(document.body, { key: 'Escape' })
  await gone()
  expect(questionIsOpen()).toBe(false)
})

test('opened from a write part it is inside it, so View as stops its buttons too', () => {
  render(<Writes><Dialog open title="Retire it?" onClose={() => {}} actions={<Button>Retire</Button>} /></Writes>)
  expect(isWriteControl(screen.getByRole('button', { name: 'Retire', hidden: true }))).toBe(true)
})

test.each([
  ['Dialog', (close: () => void) => <Dialog open title="Ask" testId="ask" onClose={close} actions={<Button>OK</Button>} />],
  ['ConfirmDialog', (close: () => void) => <ConfirmDialog open title="Ask" testId="ask" cancel="Cancel" confirm="Go" onCancel={close} onConfirm={() => {}} />],
])('Escape in a %s opened from a pane closes only it: the pane around it stays', (_name, part) => {
  const closePane = vi.fn()
  const close = vi.fn()
  render(<DrillPane kind="Shelf" title="S-1" place="right" onClose={closePane}>{part(close)}</DrillPane>)
  fireEvent.keyDown(screen.getByTestId('ask'), { key: 'Escape' })
  expect(close).toHaveBeenCalledTimes(1)
  expect(closePane).not.toHaveBeenCalled()
})

test.each([
  ['Dialog', (close: () => void) => <Dialog open title="Ask" testId="ask" onClose={close}>Words to select</Dialog>],
  ['ConfirmDialog', (close: () => void) => <ConfirmDialog open title="Ask" testId="ask" body="Words to select" cancel="Cancel" confirm="Go" onCancel={close} onConfirm={() => {}} />],
])('a press that starts inside a %s and ends outside, as when text is selected, does not close it', async (_name, part) => {
  const close = vi.fn()
  render(part(close))
  const cover = screen.getByTestId('ask').parentElement!
  const user = userEvent.setup()
  await user.pointer([{ keys: '[MouseLeft>]', target: screen.getByText('Words to select') }, { target: cover }, { keys: '[/MouseLeft]', target: cover }])
  // jsdom sends no click for such a press; a browser sends one to what holds both ends, the cover.
  fireEvent.click(cover, { detail: 1 })
  expect(close).not.toHaveBeenCalled()
  await user.click(cover)
  expect(close).toHaveBeenCalledTimes(1)
})

test('a question says why it was refused, offers other ways out, and takes back the answer that was refused', async () => {
  const retire = vi.fn()
  const { rerender } = render(<ConfirmDialog open title="Delete it?" body="This cannot be undone." cancel="Cancel" confirm="Delete" onCancel={() => {}} onConfirm={() => {}} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus())
  rerender(<ConfirmDialog open title="Delete it?" cancel="Cancel" onCancel={() => {}} onConfirm={() => {}}
    problem="It has history. Retire it instead." problemTone="plain" problemTestId="why" others={[{ words: 'Retire Instead', tone: 'primary', onChoose: retire, testId: 'retire' }]} />)
  expect(screen.getByRole('alert')).toHaveTextContent('It has history. Retire it instead.')
  expect(screen.getByTestId('why')).toHaveClass('text-ink')
  expect(within(screen.getByRole('alertdialog')).getAllByRole('button').map((b) => b.textContent)).toEqual(['Retire Instead', 'Cancel'])
  await userEvent.click(screen.getByTestId('retire'))
  expect(retire).toHaveBeenCalledTimes(1)
})

test('a question whose answer is not ready yet keeps it waiting; the safe answer works', async () => {
  const onCancel = vi.fn()
  render(<ConfirmDialog open title="Delete it?" body="Counting…" cancel="Cancel" confirm="Delete" confirmDisabled onCancel={onCancel} onConfirm={() => {}} />)
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(onCancel).toHaveBeenCalledTimes(1)
})
