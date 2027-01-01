// #1963: the kit's list of steps, as any app draws it: no server, only what a press sends and what stays when it is refused.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { LookOnly, RecordPagesProvider, Steps, ToastProvider, stepLines, type Step } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const STEPS: Step[] = [{ id: 'T-1', name: 'Read the meter', done: true }, { id: 'T-2', name: 'Check the filters', done: false }]
/** A promise answered when the test says. */
function later<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>((r) => { resolve = r }); return { promise, resolve } }
const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add A Step' })

test('says how many are done, and each is a link to its own record', () => {
  render(<RecordPagesProvider pageFor={(table, row) => `/chores/${table}/${row}`}><Steps of="C-1" table="chore" steps={STEPS} after={(step) => <i>{step.id}</i>} /></RecordPagesProvider>)
  const list = within(screen.getByRole('region', { name: 'Steps' }))
  expect(list.getByTestId('steps-done')).toHaveTextContent('1 of 2')
  expect(list.getByRole('link', { name: 'Check the filters' })).toHaveAttribute('href', '/chores/chore/T-2')
  expect(list.getAllByRole('listitem')[1]).toHaveTextContent('Check the filtersT-2')
})

test('one the viewer may not open is plain text', () => {
  render(<Steps of="C-1" table="chore" steps={[{ ...STEPS[0]!, canOpen: false }]} />)
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText('Read the meter')).toBeInTheDocument()
})

test('Enter adds one, and the box is ready for the next', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps of="C-1" table="chore" steps={STEPS} onAdd={onAdd} />)
  await userEvent.type(box(), '  Lock up {Enter}')
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(['Lock up'])
  await waitFor(() => expect(box()).toHaveValue(''))
  expect(box()).toHaveFocus()
  await userEvent.type(box(), '   {Enter}')
  expect(onAdd).toHaveBeenCalledTimes(1)
})

test('several pasted lines are one step each, after what was typed; one line is only words', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps of="C-1" table="chore" steps={[]} onAdd={onAdd} />)
  // With none yet it is one line: the box.
  expect(screen.queryByRole('heading')).toBeNull()
  await userEvent.type(box(), 'First')
  fireEvent.paste(box(), { clipboardData: { getData: () => '- Read the meter\n\n2. Check the filters\r\n[ ] Lock up' } })
  await waitFor(() => expect(onAdd).toHaveBeenCalledTimes(1))
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(['First', 'Read the meter', 'Check the filters', 'Lock up'])
  expect(fireEvent.paste(box(), { clipboardData: { getData: () => 'Only one' } })).toBe(true)
  expect(stepLines('3 filters\n-5 degrees\n[x] Done one')).toEqual(['3 filters', '-5 degrees', 'Done one'])
})

test('one refused, or too long, keeps its words and says why', async () => {
  const onAdd = vi.fn(async () => { throw new Error('This task is archived.') })
  render(<Steps of="C-1" table="chore" steps={STEPS} onAdd={onAdd} maxLength={20} />)
  await userEvent.type(box(), 'Lock up{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('This task is archived.')
  expect(box()).toHaveValue('Lock up')
  await userEvent.type(box(), ' and then go home{Enter}')
  expect(screen.getByRole('alert')).toHaveTextContent('too long')
  expect(onAdd).toHaveBeenCalledTimes(1)
  // Escape empties the box before it closes anything round it.
  const outside = vi.fn()
  document.body.addEventListener('keydown', outside, { once: true })
  await userEvent.type(box(), '{Escape}')
  expect([box().value, outside.mock.calls.length]).toEqual(['', 0])
  document.body.removeEventListener('keydown', outside)
})

test('a tick is sent once, also when pressed twice, and a refusal is said', async () => {
  let answer!: (err: Error) => void
  const onTick = vi.fn(() => new Promise((_, reject) => { answer = reject }))
  render(<Steps of="C-1" table="chore" steps={STEPS} onTick={onTick} />)
  const tick = screen.getByRole('checkbox', { name: 'Done: Check the filters' })
  await userEvent.click(tick)
  await userEvent.click(tick)
  expect(onTick).toHaveBeenCalledExactlyOnceWith(STEPS[1], true)
  // It shows as pressed at once, and goes back when it is refused.
  expect(tick).toBeChecked()
  answer(new Error('Someone else changed it.'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed it.')
  expect(tick).not.toBeChecked()
})

test('typed fast, on a slow line: no letter and no step is lost, and they come in the order typed', async () => {
  const added: string[] = [], calls: (() => void)[] = []
  render(<Steps of="C-1" table="chore" steps={STEPS} onAdd={async ([name]) => { await new Promise<void>((go) => calls.push(go)); added.push(name!) }} />)
  await userEvent.type(box(), 'alpha{Enter}bravo{Enter}charlie{Enter}del')
  expect(box()).toHaveValue('del')
  expect(screen.getAllByTestId('step-adding').map((line) => line.textContent)).toEqual(['alpha', 'bravo', 'charlie'])
  for (let i = 1; i <= 3; i++) { await waitFor(() => expect(calls).toHaveLength(i)); calls[i - 1]!() }
  await waitFor(() => expect(added).toEqual(['alpha', 'bravo', 'charlie']))
  await waitFor(() => expect(screen.queryByTestId('step-adding')).toBeNull())
  expect(box()).toHaveValue('del')
})

test('one refused while the next is typed waits beside the box, to be tried again or left out', async () => {
  let refuse!: (err: Error) => void
  const onAdd = vi.fn<(names: string[]) => Promise<boolean>>().mockImplementationOnce(() => new Promise((_, reject) => { refuse = reject })).mockResolvedValue(true)
  render(<Steps of="C-1" table="chore" steps={STEPS} onAdd={onAdd} />)
  await userEvent.type(box(), 'alpha{Enter}bra')
  refuse(new Error('Changed meanwhile.'))
  expect(await screen.findByRole('alert')).toHaveTextContent(/Changed meanwhile\.\s*Not added: “alpha”/)
  expect(box()).toHaveValue('bra')
  await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
  await waitFor(() => expect(onAdd).toHaveBeenLastCalledWith(['alpha']))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('several ticked one right after another are all ticked, and each shows at once', async () => {
  const many = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id, done: false })), sent: string[] = []
  render(<Steps of="C-1" table="chore" steps={many} onTick={async (step) => { await new Promise((later) => setTimeout(later, 20)); sent.push(step.id) }} />)
  for (const { name } of many) fireEvent.click(screen.getByRole('checkbox', { name: `Done: ${name}` }))
  expect(screen.getByTestId('steps-done')).toHaveTextContent('4 of 4 · Saving…')
  await waitFor(() => expect(sent).toEqual(['a', 'b', 'c', 'd']))
})

test('to someone who only looks: nothing to tick or add; with no steps, nothing at all', () => {
  const { rerender } = render(<Steps of="C-1" table="chore" steps={STEPS} />)
  expect(screen.getAllByRole('checkbox').every((tick) => (tick as HTMLInputElement).disabled)).toBe(true)
  expect(screen.queryByRole('textbox')).toBeNull()
  rerender(<Steps of="C-1" table="chore" steps={[]} />)
  expect(screen.queryByTestId('steps')).toBeNull()
})

test('while viewing as someone, ticking explains instead', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ may: true, viewing: { acting: false, person: 'p', name: 'Asha' } }))))
  const onTick = vi.fn()
  render(<><LookOnly /><Steps of="C-1" table="chore" steps={STEPS} onTick={onTick} onAdd={async () => true} /></>)
  await screen.findByText(/viewing/i, {}, { timeout: 5000 })
  await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Check the filters' }))
  expect(onTick).not.toHaveBeenCalled()
})

test('a page that opens records in place is told which', async () => {
  const onOpen = vi.fn()
  render(<RecordPagesProvider pageFor={() => '/x'}><Steps of="C-1" table="chore" steps={STEPS} onOpen={onOpen} /></RecordPagesProvider>)
  await userEvent.click(screen.getByRole('link', { name: 'Check the filters' }))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(STEPS[1])
})

// Found by an independent check of #1964, on a slow connection.
test('a tick carries what the person pressed, so one that waited does not undo somebody else’s', async () => {
  const slow = later<void>()
  const onTick = vi.fn((step: Step, _done: boolean) => (step.id === 'T-1' ? slow.promise : Promise.resolve()))
  const open: Step[] = [{ id: 'T-1', name: 'Read the meter', done: false }, { id: 'T-2', name: 'Check the filters', done: false }]
  const { rerender } = render(<Steps of="C-1" table="chore" steps={open} onTick={onTick} />)
  const ticks = () => screen.getAllByTestId('step-tick')
  await userEvent.click(ticks()[0]!)
  await userEvent.click(ticks()[1]!)
  expect(onTick).toHaveBeenCalledExactlyOnceWith(open[0], true)
  // Somebody else ticks the second meanwhile: the page hears of it before this person's own tick is sent.
  rerender(<Steps of="C-1" table="chore" steps={[open[0]!, { ...open[1]!, done: true }]} onTick={onTick} />)
  slow.resolve()
  await waitFor(() => expect(ticks()[1]).not.toHaveAttribute('aria-busy'))
  expect(onTick).toHaveBeenCalledTimes(1)
  expect(ticks()[1]).toBeChecked()
})

test('what was typed for one record stays with it when another is opened', async () => {
  const slow = later<boolean>()
  const first = vi.fn(() => slow.promise), second = vi.fn(async () => true)
  const { rerender } = render(<Steps of="C-1" table="chore" steps={[]} onAdd={first} />)
  await userEvent.type(box(), 'One{Enter}Two{Enter}Half a wo')
  rerender(<Steps of="C-2" table="chore" steps={[]} onAdd={second} />)
  // The other record starts with an empty box and nothing on its way.
  expect(box()).toHaveValue('')
  expect(screen.queryByTestId('step-adding')).toBeNull()
  slow.resolve(true)
  await waitFor(() => expect(first).toHaveBeenCalledTimes(2))
  expect(first.mock.calls).toEqual([[['One']], [['Two']]])
  expect(second).not.toHaveBeenCalled()
})

test('of several pasted lines the ones that fit are added, and one too long comes back to be shortened', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps of="C-1" table="chore" steps={[]} onAdd={onAdd} maxLength={12} />)
  fireEvent.paste(box(), { clipboardData: { getData: () => 'Lock up\nRead the meter in the cellar\nGo home' } })
  await waitFor(() => expect(onAdd).toHaveBeenCalledExactlyOnceWith(['Lock up', 'Go home']))
  expect(box()).toHaveValue('Read the meter in the cellar')
  expect(screen.getByRole('alert')).toHaveTextContent('too long')
})

test('while something is on its way the count says so, and a done step is named as done', async () => {
  const slow = later<void>()
  render(<Steps of="C-1" table="chore" steps={STEPS} onTick={() => slow.promise} />)
  expect(screen.getByRole('checkbox', { name: 'Done: Read the meter' })).toBeChecked()
  await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Check the filters' }))
  expect(screen.getByTestId('steps-done')).toHaveTextContent('2 of 2 · Saving…')
  // Saved: it stays as pressed while the page's own read is on its way, so nothing flickers.
  slow.resolve()
  await waitFor(() => expect(screen.getByTestId('steps-done')).toHaveTextContent(/^2 of 2$/))
  expect(screen.getByRole('checkbox', { name: 'Done: Check the filters' })).toBeChecked()
})

// Found by the second independent check of #1964.
test('a step typed while a paste is still being saved comes after it, numbered by the page as it is then', async () => {
  const slow = later<boolean>(), saved: string[][] = []
  // The page numbers from the steps it has when it is asked: the newest onAdd is the one called.
  const adder = (have: number) => vi.fn((names: string[]) => { saved.push(names.map((name, i) => `${have + i + 1}. ${name}`)); return saved.length === 1 ? slow.promise : Promise.resolve(true) })
  const { rerender } = render(<Steps of="C-7" table="chore" steps={[]} onAdd={adder(0)} />)
  fireEvent.paste(box(), { clipboardData: { getData: () => 'p1\np2\np3' } })
  await userEvent.type(box(), 'typed after{Enter}')
  // The paste is through and the page has its three steps before the typed one is sent.
  rerender(<Steps of="C-7" table="chore" steps={['p1', 'p2', 'p3'].map((name, i) => ({ id: `S-${i}`, name, done: false }))} onAdd={adder(3)} />)
  slow.resolve(true)
  await waitFor(() => expect(saved).toEqual([['1. p1', '2. p2', '3. p3'], ['4. typed after']]))
})

test('a tick that waited is for the step as it is by then: renamed meanwhile, it is still ticked', async () => {
  const slow = later<void>()
  const onTick = vi.fn((step: Step, _done: boolean) => (step.id === 'T-1' ? slow.promise : Promise.resolve()))
  const open: Step[] = [{ id: 'T-1', name: 'Read the meter', done: false }, { id: 'T-2', name: 'Check the filters', done: false }]
  const { rerender } = render(<Steps of="C-8" table="chore" steps={open} onTick={onTick} />)
  await userEvent.click(screen.getAllByTestId('step-tick')[0]!)
  await userEvent.click(screen.getAllByTestId('step-tick')[1]!)
  const renamed = { ...open[1]!, name: 'Check both filters' }
  rerender(<Steps of="C-8" table="chore" steps={[open[0]!, renamed]} onTick={onTick} />)
  slow.resolve()
  await waitFor(() => expect(onTick).toHaveBeenCalledTimes(2))
  expect(onTick).toHaveBeenLastCalledWith(renamed, true)
})

test('a record left while its steps are being saved is still protected, and shows them as pressed when opened again', async () => {
  const slow = later<void>()
  const asked = () => { const leaving = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(leaving); return leaving.defaultPrevented }
  const { rerender } = render(<Steps of="C-9" table="chore" steps={STEPS} onTick={() => slow.promise} />)
  expect(asked()).toBe(false)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Done: Check the filters' }))
  expect(asked()).toBe(true)
  // Another record is opened: the browser still asks, and that record shows nothing of this one.
  rerender(<Steps of="C-10" table="chore" steps={[{ id: 'X-1', name: 'Other', done: false }]} onTick={async () => {}} />)
  expect(asked()).toBe(true)
  expect(screen.getByTestId('steps-done')).toHaveTextContent(/^0 of 1$/)
  // Back on the first while it still saves: as pressed, and it says so.
  rerender(<Steps of="C-9" table="chore" steps={STEPS} onTick={() => slow.promise} />)
  expect(screen.getByTestId('steps-done')).toHaveTextContent('2 of 2 · Saving…')
  slow.resolve()
  await waitFor(() => expect(asked()).toBe(false))
})

test('two pasted lines that are too long both come to the box, one after the other', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps of="C-11" table="chore" steps={[]} onAdd={onAdd} maxLength={12} />)
  fireEvent.paste(box(), { clipboardData: { getData: () => 'Lock up\nRead the meter in the cellar\nCheck every filter twice' } })
  await waitFor(() => expect(box()).toHaveValue('Read the meter in the cellar'))
  expect(screen.getByRole('alert')).toHaveTextContent('One more line is too long')
  await userEvent.clear(box())
  await userEvent.type(box(), 'Read meter{Enter}')
  await waitFor(() => expect(box()).toHaveValue('Check every filter twice'))
  await userEvent.clear(box())
  await userEvent.type(box(), 'Filters{Enter}')
  await waitFor(() => expect(onAdd.mock.calls).toEqual([[['Lock up']], [['Read meter']], [['Filters']]]))
  expect(box()).toHaveValue('')
})

test('a step refused after its record was left is said where the person is now, with its words', async () => {
  const slow = later<boolean>()
  const { rerender } = render(<ToastProvider><Steps of="C-12" table="chore" steps={[]} onAdd={() => slow.promise.then(() => { throw new Error('This task is closed.') })} /></ToastProvider>)
  await userEvent.type(box(), 'Lock up{Enter}')
  rerender(<ToastProvider><Steps of="C-13" table="chore" steps={[]} onAdd={async () => true} /></ToastProvider>)
  slow.resolve(true)
  expect(await screen.findByText('Not added to steps: “Lock up”. This task is closed.')).toBeInTheDocument()
  // The record that is open says nothing of it under its own box.
  expect(within(screen.getByRole('region', { name: 'Steps' })).queryByRole('alert')).toBeNull()
})

test('after Try Again and Leave Out the box has the focus again, and a refusal is brought into sight', async () => {
  const into = vi.fn()
  Element.prototype.scrollIntoView = into
  let refuse = true
  const onAdd = vi.fn(async () => { if (refuse) throw new Error('Try later.'); return true })
  render(<Steps of="C-14" table="chore" steps={[]} onAdd={onAdd} />)
  fireEvent.paste(box(), { clipboardData: { getData: () => 'One\nTwo' } })
  await userEvent.click(await screen.findByRole('button', { name: 'Try Again' }))
  expect(box()).toHaveFocus()
  expect(into).toHaveBeenCalled()
  await userEvent.click(await screen.findByRole('button', { name: 'Leave Out' }))
  expect(box()).toHaveFocus()
  expect(screen.queryByRole('alert')).toBeNull()
  refuse = false
})
