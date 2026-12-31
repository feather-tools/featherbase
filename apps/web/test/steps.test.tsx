// #1963: the kit's list of steps, as any app draws it: no server, only what a press sends and what stays when it is refused.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { LookOnly, RecordPagesProvider, Steps, stepLines, type Step } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })
const STEPS: Step[] = [{ id: 'T-1', name: 'Read the meter', done: true }, { id: 'T-2', name: 'Check the filters', done: false }]
const box = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Add A Step' })

test('says how many are done, and each is a link to its own record', () => {
  render(<RecordPagesProvider pageFor={(table, row) => `/chores/${table}/${row}`}><Steps table="chore" steps={STEPS} after={(step) => <i>{step.id}</i>} /></RecordPagesProvider>)
  const list = within(screen.getByRole('region', { name: 'Steps' }))
  expect(list.getByTestId('steps-done')).toHaveTextContent('1 of 2')
  expect(list.getByRole('link', { name: 'Check the filters' })).toHaveAttribute('href', '/chores/chore/T-2')
  expect(list.getAllByRole('listitem')[1]).toHaveTextContent('Check the filtersT-2')
})

test('one the viewer may not open is plain text', () => {
  render(<Steps table="chore" steps={[{ ...STEPS[0]!, canOpen: false }]} />)
  expect(screen.queryByRole('link')).toBeNull()
  expect(screen.getByText('Read the meter')).toBeInTheDocument()
})

test('Enter adds one, and the box is ready for the next', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps table="chore" steps={STEPS} onAdd={onAdd} />)
  await userEvent.type(box(), '  Lock up {Enter}')
  expect(onAdd).toHaveBeenCalledExactlyOnceWith(['Lock up'])
  await waitFor(() => expect(box()).toHaveValue(''))
  expect(box()).toHaveFocus()
  await userEvent.type(box(), '   {Enter}')
  expect(onAdd).toHaveBeenCalledTimes(1)
})

test('several pasted lines are one step each, after what was typed; one line is only words', async () => {
  const onAdd = vi.fn(async () => true)
  render(<Steps table="chore" steps={[]} onAdd={onAdd} />)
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
  render(<Steps table="chore" steps={STEPS} onAdd={onAdd} maxLength={20} />)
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
  render(<Steps table="chore" steps={STEPS} onTick={onTick} />)
  const tick = screen.getByRole('checkbox', { name: 'Mark done: Check the filters' })
  await userEvent.click(tick)
  await userEvent.click(tick)
  expect(onTick).toHaveBeenCalledExactlyOnceWith(STEPS[1])
  // It shows as pressed at once, and goes back when it is refused.
  expect(tick).toBeChecked()
  answer(new Error('Someone else changed it.'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Someone else changed it.')
  expect(tick).not.toBeChecked()
})

test('typed fast, on a slow line: no letter and no step is lost, and they come in the order typed', async () => {
  const added: string[] = [], calls: (() => void)[] = []
  render(<Steps table="chore" steps={STEPS} onAdd={async ([name]) => { await new Promise<void>((go) => calls.push(go)); added.push(name!) }} />)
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
  render(<Steps table="chore" steps={STEPS} onAdd={onAdd} />)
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
  render(<Steps table="chore" steps={many} onTick={async (step) => { await new Promise((later) => setTimeout(later, 20)); sent.push(step.id) }} />)
  for (const { name } of many) fireEvent.click(screen.getByRole('checkbox', { name: `Mark done: ${name}` }))
  expect(screen.getByTestId('steps-done')).toHaveTextContent('4 of 4')
  await waitFor(() => expect(sent).toEqual(['a', 'b', 'c', 'd']))
})

test('to someone who only looks: nothing to tick or add; with no steps, nothing at all', () => {
  const { rerender } = render(<Steps table="chore" steps={STEPS} />)
  expect(screen.getAllByRole('checkbox').every((tick) => (tick as HTMLInputElement).disabled)).toBe(true)
  expect(screen.queryByRole('textbox')).toBeNull()
  rerender(<Steps table="chore" steps={[]} />)
  expect(screen.queryByTestId('steps')).toBeNull()
})

test('while viewing as someone, ticking explains instead', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ may: true, viewing: { acting: false, person: 'p', name: 'Asha' } }))))
  const onTick = vi.fn()
  render(<><LookOnly /><Steps table="chore" steps={STEPS} onTick={onTick} onAdd={async () => true} /></>)
  await screen.findByText(/viewing/i, {}, { timeout: 5000 })
  await userEvent.click(screen.getByRole('checkbox', { name: 'Mark done: Check the filters' }))
  expect(onTick).not.toHaveBeenCalled()
})

test('a page that opens records in place is told which', async () => {
  const onOpen = vi.fn()
  render(<RecordPagesProvider pageFor={() => '/x'}><Steps table="chore" steps={STEPS} onOpen={onOpen} /></RecordPagesProvider>)
  await userEvent.click(screen.getByRole('link', { name: 'Check the filters' }))
  expect(onOpen).toHaveBeenCalledExactlyOnceWith(STEPS[1])
})
