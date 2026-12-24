// #1660: a record's retirement, the UI kit's part on its own, as a package's page shows it. What is offered is the
// server's to say, a refusal is shown in its words, and nothing is offered before it has answered.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, RecordRetirement, STARS_TOPIC, onPlatformChange, recordPath, rowCapabilitiesPath, tableRecordsPath, usePlatformRead, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

const PRIYA = 'psn_madeupmadeupmadeupaa'
const RETIRED = { retired_at: '2026-12-22T10:00:00Z', retired_by: PRIYA, retired_reason: 'Entered twice' }

interface World { retired?: boolean; may?: { retire?: boolean; reactivate?: boolean }; send?: () => Promise<unknown>; person?: object | null; named?: string | null; by?: string | null; accounts?: boolean }
/** A made-up platform holding one Task, which retiring and reactivating change. */
function platform({ retired = false, may = { retire: true, reactivate: true }, send = async () => ({}), person = { id: PRIYA, name: 'Priya Nair', can_open: true }, named = null, by = PRIYA, accounts = false }: World = {}) {
  const state = { retired }
  const sent: [string, unknown][] = []
  const get = vi.fn(async (path: string) => {
    if (path === rowCapabilitiesPath('Task', 'T 1')) return { retire: !state.retired && !!may.retire, reactivate: state.retired && !!may.reactivate }
    if (path === recordPath('Task', 'T 1')) return state.retired ? { ...RETIRED, retired_by: by } : { retired_at: null }
    if (path === '/api/navigable_tables') return { tables: accounts ? ['Service Account'] : [] }
    return { data: state.retired ? [] : [{ row_id: 'T 1' }] }
  })
  const calls = {
    get, patch: vi.fn(), put: vi.fn(), delete: vi.fn(), upload: vi.fn(), download: vi.fn(),
    post: async (path: string, body: unknown) => {
      if (path === '/api/people/actor_names') return { names: { [String(by)]: named } }
      if (path === '/api/row_people') return person ? { 'T 1': { retired_by: person } } : {}
      sent.push([path, body])
      await send()
      state.retired = path.endsWith(':retire')
      return {}
    },
  } as unknown as PlatformCalls
  return { calls, sent, get, state }
}

/** A list on the same page, naming the Table's topic. */
function TaskList() {
  const list = usePlatformRead<{ data: unknown[] }>('/api/table/Task?fields=%5B%22row_id%22%5D', { topics: [tableRecordsPath('Task')] })
  return <p data-testid="count">{list.data?.data.length}</p>
}
function page(world: World = {}, onChange?: () => void) {
  const made = platform(world)
  render(<PlatformProvider calls={made.calls}><RecordRetirement table="Task" row="T 1" name="Count the shelf" kind="Task" onChange={onChange} /><TaskList /></PlatformProvider>)
  return made
}
const retireBecause = async (reason: string) => {
  await userEvent.click(await screen.findByTestId('record-retire'))
  await userEvent.type(screen.getByLabelText('Reason'), reason)
  await userEvent.click(screen.getByTestId('retire-row-confirm'))
}

test('retiring asks why, then says who, when and why, and the lists on the page read again', async () => {
  const onChange = vi.fn()
  const heard: string[] = []
  const stop = onPlatformChange((topics) => heard.push(...topics))
  const { sent } = page({}, onChange)
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'))
  await userEvent.click(await screen.findByTestId('record-retire'))
  const dialog = screen.getByRole('dialog', { name: 'Retire Task: Count the shelf?' })
  expect(within(dialog).getByTestId('retire-row-confirm')).toBeDisabled()
  await userEvent.type(screen.getByLabelText('Reason'), '  Entered twice ')
  await userEvent.click(within(dialog).getByTestId('retire-row-confirm'))
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  expect(sent).toEqual([['/api/table/Task/T%201:retire', { reason: 'Entered twice' }]])
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Retired .+ by Priya Nair — Entered twice$/))
  expect(screen.getByRole('link', { name: 'Priya Nair' })).toHaveAttribute('data-table', 'Person')
  expect(screen.getByTestId('count')).toHaveTextContent('0')
  expect(onChange).toHaveBeenCalledTimes(1)
  // the sidebar's stars, and the record's history wherever it shows
  expect(heard).toEqual(expect.arrayContaining([STARS_TOPIC, '/api/activity/Task/T%201']))
  stop()
})

test('reactivating puts it back in use, and the lists on the page read again', async () => {
  const onChange = vi.fn()
  const { sent } = page({ retired: true }, onChange)
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  await waitFor(() => expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument())
  expect(sent).toEqual([['/api/table/Task/T%201:reactivate', {}]])
  expect(screen.getByTestId('record-retire')).toBeInTheDocument()
  expect(screen.getByTestId('count')).toHaveTextContent('1')
  expect(onChange).toHaveBeenCalledTimes(1)
})

test('someone the server says may do neither sees who retired it, and no way to change it', async () => {
  page({ retired: true, may: {}, person: { id: PRIYA, name: 'Priya Nair', can_open: false } })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Priya Nair'))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test('a record in use shows nothing to someone who may not retire it', async () => {
  const { get } = page({ may: {} })
  await waitFor(() => expect(get).toHaveBeenCalledWith(rowCapabilitiesPath('Task', 'T 1')))
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'))
  expect(screen.queryByTestId('record-retirement')).not.toBeInTheDocument()
})

test("a refusal is shown in the platform's words, and the question stays open", async () => {
  page({ send: async () => { throw new PlatformRefusal('Tasks with open counts stay', 403, 'PermissionError') } })
  await retireBecause('Entered twice')
  expect(await screen.findByTestId('retire-row-error')).toHaveTextContent('Tasks with open counts stay')
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})

test('a refused reactivation says why; one never answered says it failed', async () => {
  let err: Error = new PlatformRefusal('View as is read-only', 403)
  page({ retired: true, send: async () => { throw err } })
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('View as is read-only')
  err = new TypeError('Failed to fetch')
  await userEvent.click(screen.getByTestId('record-reactivate'))
  await waitFor(() => expect(screen.getByTestId('record-retirement-error')).toHaveTextContent('Reactivate failed'))
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
})

test('refused because someone else did it first, the page shows the record as it is now', async () => {
  const taken = async () => { made.state.retired = !made.state.retired; throw new PlatformRefusal('Task T 1 is already so', 417) }
  const made = page({ send: () => taken() })
  await retireBecause('Entered twice')
  expect(await screen.findByTestId('retire-row-error')).toHaveTextContent('Task T 1 is already so')
  expect(await screen.findByTestId('retired-badge')).toBeInTheDocument()
  // Escape closes the question wherever the focus is
  await userEvent.click(screen.getByRole('heading', { name: /Retire Task/ }))
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('Task T 1 is already so')
  expect(await screen.findByTestId('record-retire')).toBeInTheDocument()
})

test('each control that changes something sits where View as guards it', async () => {
  page()
  await userEvent.click(await screen.findByTestId('record-retire'))
  for (const id of ['record-retire', 'retire-reason', 'retire-row-confirm']) expect(screen.getByTestId(id).closest('[data-writes]')).not.toBeNull()
  cleanup()
  page({ retired: true })
  expect((await screen.findByTestId('record-reactivate')).closest('[data-writes]')).not.toBeNull()
})

test('a person is named even where only a share reaches the record, as plain text', async () => {
  page({ retired: true, person: null, named: 'Priya Nair' })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Priya Nair'))
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test('an id people never see is never shown', async () => {
  page({ retired: true, person: null })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Unnamed person'))
  expect(screen.getByTestId('retired-notice')).not.toHaveTextContent('psn_')
  cleanup()
  page({ retired: true, by: null })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by someone'))
})

test('a service account is a link for those who may open service accounts', async () => {
  const by = 'svc_madeupmadeupmadeupaa'
  page({ retired: true, by, person: { id: by, name: 'Automation (Nightly)', can_open: false }, accounts: true })
  expect(await screen.findByRole('link', { name: 'Automation (Nightly)' })).toHaveAttribute('data-table', 'Service Account')
})

test('retired by a tester acting as someone names both', async () => {
  page({ retired: true, person: { id: PRIYA, name: 'Priya Nair', can_open: true, acting: { tester: { id: 'psn_madeupmadeupmadeupbb', name: 'Ravi Tester', can_open: false } } } })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Priya Nair · by Ravi Tester (acting)'))
  expect(screen.queryByRole('link', { name: 'Ravi Tester' })).not.toBeInTheDocument()
})

test("the page's own refresh failing does not say the change failed", async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  page({}, () => { throw new Error('the list was not read') })
  await retireBecause('Entered twice')
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retire')).toBeInTheDocument()
  expect(screen.queryByTestId('record-retirement-error')).not.toBeInTheDocument()
  expect(said).toHaveBeenCalledTimes(2)
  said.mockRestore()
})

test('a record that could not be read says so', async () => {
  const { calls } = platform()
  render(<PlatformProvider calls={{ ...calls, get: async () => { throw new PlatformRefusal('No', 403) } }}><RecordRetirement table="Task" row="T 1" name="x" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Whether this is retired could not be read.')
})

test('names the platform fails to give leave the person unnamed, and the record is still shown as retired', async () => {
  const { calls } = platform({ retired: true })
  const nameless = { ...calls, post: async () => { throw new PlatformRefusal('Internal server error', 500, 'ServerError') } } as PlatformCalls
  render(<PlatformProvider calls={nameless}><RecordRetirement table="Task" row="T 1" name="Count the shelf" kind="Task" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Unnamed person'))
})
