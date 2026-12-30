// #1904: the box that adds to a list, and what was just added, on made-up rows with no platform behind them. With the server
// and a Table's own list: scenarios/shared-list.test.tsx.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { AddBox, PlatformProvider, PlatformRefusal, RecordList, ToastProvider, groupedBy, installFinishKeys, type AddBoxProps, type AddMark, type ListAt, type PlatformCalls, type RecordListPieces } from '@featherbase/ui-kit'

afterEach(() => { cleanup(); vi.useRealTimers() })
const META = { columns: [{ column_name: 'title', label: 'Title', column_type: 'Data' }, { column_name: 'about', label: 'About', column_type: 'Long Text' }, { column_name: 'due', label: 'Due', column_type: 'Date' }], creatable_columns: ['title', 'about', 'due'] }
const refuse = (path: string): never => { throw new PlatformRefusal(`not here: ${path}`, 404, 'NotFoundError') }
function platform(post: PlatformCalls['post'] = (async () => ({ row_id: 'T-9' })) as PlatformCalls['post']) {
  return { get: async (path: string) => (path.endsWith(':meta') ? META : refuse(path)), post } as unknown as PlatformCalls
}
const box = () => screen.getByRole('combobox', { name: 'Add Task' })
const offers = () => screen.queryAllByRole('option').map((option) => option.textContent)
const settle = () => act(async () => { await new Promise((done) => setTimeout(done)) })

describe('the box says what it will do', () => {
  function drawn(props: Partial<AddBoxProps> = {}, post?: PlatformCalls['post']) {
    const onAdd = vi.fn<NonNullable<AddBoxProps['onAdd']>>(async () => true)
    render(<PlatformProvider calls={platform(post)}><AddBox noun="Task" {...('onAdd' in props ? {} : { onAdd })} {...props} /></PlatformProvider>)
    return onAdd
  }

  test('nothing while it is empty; then that Enter adds, and empties it for the next', async () => {
    const onAdd = drawn()
    await userEvent.click(box())
    expect(offers()).toEqual([])
    await userEvent.type(box(), 'Order the racks ')
    expect(offers()).toEqual(['Add Task “Order the racks”Enter'])
    await userEvent.keyboard('{Enter}')
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ words: 'Order the racks', picked: {}, values: {} })
    expect(box()).toHaveValue('')
    expect(box()).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    expect(onAdd).toHaveBeenCalledOnce()
  })

  test('it names what it adds, with the right article', () => {
    drawn({ noun: 'Errand' })
    expect(screen.getByRole('combobox', { name: 'Add Errand' })).toHaveAttribute('placeholder', 'Add an errand')
  })

  test('the keys that finish a text add too, and press no other button', async () => {
    installFinishKeys(document)
    const onAdd = drawn(), other = vi.fn(), next = document.createElement('button')
    next.className = 'primary'; next.textContent = 'New Project'; next.onclick = other
    box().closest('[data-testid]')!.parentElement!.parentElement!.append(next)
    await userEvent.type(box(), 'Racks')
    expect(next).not.toHaveAttribute('aria-keyshortcuts')
    await userEvent.keyboard('{Control>}{Enter}{/Control}')
    expect(onAdd).toHaveBeenCalledOnce()
    expect(other).not.toHaveBeenCalled()
    next.remove()
  })

  test('an app has its own word for adding, and a press on the line adds too', async () => {
    const onAdd = drawn({ verb: 'Raise', noun: 'Ticket' })
    await userEvent.type(screen.getByRole('combobox', { name: 'Raise Ticket' }), 'No light')
    await userEvent.click(screen.getByRole('option', { name: /^Raise Ticket “No light”/ }))
    expect(onAdd).toHaveBeenCalledOnce()
  })

  test('the next line searches for the words instead, and takes them out of the box', async () => {
    const onSearch = vi.fn(), onAdd = drawn({ onSearch })
    await userEvent.type(box(), 'racks{ArrowDown}{Enter}')
    expect(onSearch).toHaveBeenCalledExactlyOnceWith('racks')
    expect(onAdd).not.toHaveBeenCalled()
    expect(box()).toHaveValue('')
  })

  test('Escape puts the lines away, then empties the box, and closes nothing around it', async () => {
    const around = vi.fn()
    render(<div onKeyDown={around}><PlatformProvider calls={platform()}><AddBox noun="Task" onAdd={async () => true} /></PlatformProvider></div>)
    await userEvent.type(box(), 'racks')
    around.mockClear()
    await userEvent.keyboard('{Escape}')
    expect(offers()).toEqual([])
    expect(box()).toHaveValue('racks')
    await userEvent.keyboard('{Escape}')
    expect(box()).toHaveValue('')
    expect(around).not.toHaveBeenCalled()
    await userEvent.keyboard('{Escape}')
    expect(around).toHaveBeenCalled()
  })

  test('left for something else on the page, the lines go and the words stay', async () => {
    drawn()
    await userEvent.type(box(), 'racks')
    await userEvent.tab()
    expect(offers()).toEqual([])
    expect(box()).toHaveValue('racks')
  })

  test('not added, or refused: the words stay, and the reason is said', async () => {
    const onAdd = vi.fn<NonNullable<AddBoxProps['onAdd']>>(async () => false)
    drawn({ onAdd })
    await userEvent.type(box(), 'racks{Enter}')
    expect(box()).toHaveValue('racks')
    onAdd.mockRejectedValueOnce(new Error('You may not add tasks here'))
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('You may not add tasks here')
    onAdd.mockRejectedValueOnce(undefined)
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('alert')).toHaveTextContent('That did not go through. Try again.')
  })
})

describe('more details', () => {
  const draw = (post: PlatformCalls['post'], props: Partial<AddBoxProps> = {}) =>
    render(<PlatformProvider calls={platform(post)}><AddBox noun="Task" table="task" column="title" fields={['about']} set={{ stage: 'Open' }} {...props} /></PlatformProvider>)

  test('fewer details, by its button or Escape, keeps what was written', async () => {
    draw(vi.fn() as unknown as PlatformCalls['post'])
    await userEvent.type(box(), 'Racks{ArrowDown}{Enter}')
    await userEvent.type(await screen.findByRole('textbox', { name: 'About' }), 'Tall{Escape}')
    expect(screen.queryByRole('textbox', { name: 'About' })).toBeNull()
    expect(box()).toHaveFocus()
    await userEvent.type(box(), 's{ArrowDown}{Enter}')
    expect(await screen.findByRole('textbox', { name: 'About' })).toHaveValue('Tall')
    await userEvent.click(screen.getByRole('button', { name: 'Fewer Details' }))
    expect(box()).toHaveValue('Rackss')
  })

  test('a field it cannot do without is asked for, though the page did not name it', async () => {
    const post = vi.fn().mockRejectedValueOnce(new PlatformRefusal('Due is required', 417, 'ValidationError', { due: 'Due is required' })).mockResolvedValueOnce({ row_id: 'T-9' })
    draw(post as unknown as PlatformCalls['post'])
    await userEvent.type(box(), 'Racks{Enter}')
    const due = await screen.findByLabelText('Due')
    expect(screen.getByRole('alert')).toHaveTextContent('Fill in what is missing, then add it.')
    fireEvent.change(due, { target: { value: '2026-12-31' } })
    await userEvent.click(screen.getByRole('button', { name: 'Add Task' }))
    expect(post).toHaveBeenLastCalledWith('/api/table/task', { stage: 'Open', due: '2026-12-31', title: 'Racks' })
  })
})

describe('marks that pick a record from inside the words', () => {
  const projects = ['Store opening', 'Store audit', 'Payroll'].map((label, i) => ({ id: `P-${i + 1}`, label }))
  const hash: AddMark = { mark: '#', name: 'project', label: 'Projects', find: (query) => projects.filter((p) => p.label.toLowerCase().includes(query.toLowerCase())) }
  let answer: (matches: { id: string; label: string }[]) => void
  const at: AddMark = { mark: '@', name: 'person', label: 'People', find: () => new Promise((done) => { answer = done }) }
  function draw() {
    const onAdd = vi.fn(async () => true)
    render(<PlatformProvider calls={platform()}><AddBox noun="Task" marks={[hash, at]} onAdd={onAdd} /></PlatformProvider>)
    return onAdd
  }

  test('the first Enter picks the match, the next one adds; what was picked can be taken out', async () => {
    const onAdd = draw()
    await userEvent.type(box(), 'Order racks #store')
    await waitFor(() => expect(offers()).toEqual(['#Store opening', '#Store audit']))
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(box()).toHaveValue('Order racks ')
    await userEvent.click(screen.getByRole('button', { name: 'Remove Store audit' }))
    await userEvent.type(box(), '#pay')
    await waitFor(() => expect(offers()).toEqual(['#Payroll']))
    await userEvent.keyboard('{Enter}')
    expect(onAdd).not.toHaveBeenCalled()
    await userEvent.keyboard('{Enter}')
    expect(onAdd).toHaveBeenCalledExactlyOnceWith({ words: 'Order racks', picked: { project: { id: 'P-3', label: 'Payroll' } }, values: {} })
  })

  test('Enter before the people are found picks the first once they are', async () => {
    const onAdd = draw()
    await userEvent.type(box(), 'Order racks @ravi{Enter}')
    expect(onAdd).not.toHaveBeenCalled()
    await act(async () => answer([{ id: 'psn_b', label: 'Ravi Nair · Buyer' }]))
    expect(screen.getByRole('button', { name: 'Remove Ravi Nair' })).toBeVisible()
  })

  test('a mark that finds nothing, or whose matches are put away, is words like any other', async () => {
    const onAdd = draw()
    await userEvent.type(box(), 'Fix lamp #7')
    await waitFor(() => expect(offers()).toEqual(['Add Task “Fix lamp #7”Enter']))
    await userEvent.clear(box())
    await userEvent.type(box(), '#store')
    await waitFor(() => expect(offers()).toHaveLength(2))
    await userEvent.keyboard('{Escape}{Enter}')
    expect(onAdd).toHaveBeenLastCalledWith(expect.objectContaining({ words: '#store', picked: {} }))
  })
})

// ---- What was just added, in its list ----

type Job = { row_id: string; title: string; stage: string }
const job = (n: number): Job => ({ row_id: `J-${n}`, title: `Job ${n}`, stage: n % 2 ? 'Open' : 'Done' })
const added = () => [...document.querySelectorAll('[data-added]')].map((each) => each.getAttribute('data-row'))
/** `says`: how the page says that it added something: with its id, or only that it did, before its rows come in or after. */
function List({ says, from = 3, ...more }: { says: 'id' | 'before' | 'after' | 'never'; from?: number } & Partial<RecordListPieces<Job>>) {
  const [rows, setRows] = useState(() => Array.from({ length: from }, (_, i) => job(i + 1)))
  const add = (at: ListAt) => { const next = job(rows.length + 1), come = () => setRows((was) => [...was, next]); if (says === 'before') { at.added(); setTimeout(come) } else { come(); if (says === 'id') at.added(next.row_id); if (says === 'after') setTimeout(at.added) } }
  return <RecordList name="jobs" label="Jobs" rows={rows} nameOf={(row) => row.title} search={(row) => [row.title]} empty={{ title: 'No jobs', body: 'None.' }} card={(row) => row.title}
    columns={[{ name: 'title', label: 'Job', cell: (row) => row.title }]} record={(row, at) => <><h2>{row.title}</h2><textarea aria-label="Words" /><button onClick={at.close}>Close it</button></>}
    header={(at) => ({ entry: <input aria-label="New" onKeyDown={(e) => { if (e.key === 'Enter') add(at) }} /> })} {...more} />
}
const draw = async (list: React.ReactElement) => { render(<PlatformProvider calls={platform()}><ToastProvider>{list}</ToastProvider></PlatformProvider>); await settle() }
const enter = async () => { await userEvent.type(screen.getByLabelText('New'), '{Enter}'); await settle() }

describe('what was just added', () => {
  test.each(['id', 'before', 'after', 'never'] as const)('is marked and open, the keyboard still in the box; the page says it: %s', async (says) => {
    await draw(<List says={says} />)
    await enter()
    expect(added()).toEqual(['J-4'])
    expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Job 4')
    expect(screen.getByLabelText('New')).toHaveFocus()
    await enter()
    expect(added()).toEqual(['J-5'])
  })

  test('the first one in an empty list too', async () => {
    await draw(<List says="after" from={0} />)
    await enter()
    expect(added()).toEqual(['J-1'])
  })

  test('a search that would hide it ends', async () => {
    await draw(<List says="id" />)
    await act(async () => { fireEvent.click(screen.getByTestId('search')) })
    await userEvent.type(screen.getByTestId('search-box'), 'Job 1')
    await enter()
    expect(added()).toEqual(['J-4'])
  })

  test('it is only marked where nobody has records open beside the list, and no longer once another is opened', async () => {
    await draw(<List says="id" start={{ beside: false }} />)
    await enter()
    expect(added()).toEqual(['J-4'])
    expect(screen.queryByTestId('beside')).toBeNull()
    await act(async () => { fireEvent.click(screen.getByText('Job 1')) })
    expect(added()).toEqual([])
  })

  test('a record with words not saved stays open', async () => {
    await draw(<List says="id" writing={() => true} />)
    await enter()
    expect(within(screen.getByTestId('beside')).getByRole('heading')).toHaveTextContent('Job 1')
    expect(added()).toEqual(['J-4'])
  })

  test('a board and cards mark it too', async () => {
    const groupings = [groupedBy<Job>({ name: 'stage', label: 'Stage', by: (row) => row.stage, order: ['Open', 'Done'] })]
    await draw(<List says="id" groupings={groupings} start={{ layout: 'board' }} />)
    await enter()
    expect(added()).toEqual(['J-4'])
    cleanup()
    await draw(<List says="id" start={{ layout: 'cards' }} />)
    await enter()
    expect(added()).toEqual(['J-4'])
  })

  test('a row somebody else adds is not marked', async () => {
    const Live = () => { const [more, setMore] = useState(false); return <><button onClick={() => setMore(true)}>Come in</button><RecordList name="jobs" label="Jobs" rows={more ? [job(1), job(2)] : [job(1)]} nameOf={(row: Job) => row.title} empty={{ title: 'No', body: 'None' }} card={(row: Job) => row.title} columns={[{ name: 'title', label: 'Job', cell: (row: Job) => row.title }]} record={false} /></> }
    await draw(<Live />)
    await userEvent.click(screen.getByRole('button', { name: 'Come in' }))
    expect(added()).toEqual([])
  })
})
