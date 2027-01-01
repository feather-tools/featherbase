// #1660, #1966: deleting a record and bringing it back, the UI kit's part on its own, as an app's page shows it. What
// is offered is the server's to say, a refusal is shown in its words, and nothing is offered before it has answered.
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, test, vi } from 'vitest'
import { PlatformProvider, PlatformRefusal, RecordRetirement, STARS_TOPIC, ToastProvider, onPlatformChange, recordPath, rowCapabilitiesPath, tableRecordsPath, usePlatformRead, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

const PRIYA = 'psn_madeupmadeupmadeupaa'
const RETIRED = { retired_at: '2026-12-22T10:00:00Z', retired_by: PRIYA, retired_reason: null as string | null }

interface World { retired?: boolean; reason?: string | null; may?: { retire?: boolean; reactivate?: boolean }; send?: () => Promise<unknown>; person?: object | null; named?: string | null; by?: string | null; accounts?: boolean }
/** A made-up platform holding one Task, which deleting and restoring change. */
function platform({ retired = false, reason = null, may = { retire: true, reactivate: true }, send = async () => ({}), person = { id: PRIYA, name: 'Priya Nair', can_open: true }, named = null, by = PRIYA, accounts = false }: World = {}) {
  const state = { retired }
  const sent: [string, unknown][] = []
  const get = vi.fn(async (path: string) => {
    if (path === rowCapabilitiesPath('Task', 'T 1')) return { retire: !state.retired && !!may.retire, reactivate: state.retired && !!may.reactivate }
    if (path === recordPath('Task', 'T 1')) return state.retired ? { ...RETIRED, retired_by: by, retired_reason: reason } : { retired_at: null }
    if (path === '/api/navigable_tables') return { tables: accounts ? ['Service Account'] : [] }
    return { data: state.retired ? [] : [{ row_id: 'T 1' }] }
  })
  const calls = {
    get, patch: vi.fn(), put: vi.fn(), upload: vi.fn(), download: vi.fn(),
    // A delete keeps the record, as the server does for a Table that keeps what is deleted from it.
    delete: async (path: string) => {
      sent.push([`DELETE ${path}`, undefined])
      await send()
      state.retired = true
      return {}
    },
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
/** The part on a page that has toasts, as the Admin and an app's page in the platform's chrome do. */
function page(world: World = {}, onChange?: () => void) {
  const made = platform(world)
  render(<ToastProvider><PlatformProvider calls={made.calls}><RecordRetirement table="Task" row="T 1" name="Count the shelf" onChange={onChange} /><TaskList /></PlatformProvider></ToastProvider>)
  return made
}
const DELETED = ['DELETE /api/table/Task/T%201', undefined]

test('Delete asks nothing, then says who and when, and the lists on the page read again; Undo brings it back', async () => {
  const onChange = vi.fn()
  const heard: string[] = []
  const stop = onPlatformChange((topics) => heard.push(...topics))
  const { sent } = page({}, onChange)
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'))
  const button = await screen.findByTestId('record-retire')
  expect(button).toHaveTextContent(/^Delete$/)
  await userEvent.click(button)
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByTestId('retired-badge')).toHaveTextContent(/^Deleted$/)
  expect(sent).toEqual([DELETED])
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Deleted .+ by Priya Nair$/))
  expect(screen.getByRole('link', { name: 'Priya Nair' })).toHaveAttribute('data-table', 'Person')
  expect(screen.getByTestId('count')).toHaveTextContent('0')
  await waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
  // the sidebar's stars, and the record's history wherever it shows
  expect(heard).toEqual(expect.arrayContaining([STARS_TOPIC, '/api/activity/Task/T%201']))

  expect(screen.getByTestId('deleted-notice')).toHaveTextContent(/^“Count the shelf” deleted$/)
  const undo = screen.getByTestId('toast-action')
  expect(undo).toHaveTextContent(/^Undo$/)
  await userEvent.click(undo)
  await waitFor(() => expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument())
  expect(sent).toEqual([DELETED, ['/api/table/Task/T%201:reactivate', {}]])
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  expect(await screen.findByTestId('record-retire')).toBeInTheDocument()
  expect(screen.getByTestId('count')).toHaveTextContent('1')
  await waitFor(() => expect(onChange).toHaveBeenCalledTimes(2))
  stop()
})

test('an Undo the platform refuses says why, and the record stays deleted', async () => {
  let refuse = false
  page({ send: async () => { if (refuse) throw new PlatformRefusal('Only its owner may restore it', 403, 'PermissionError') } })
  await userEvent.click(await screen.findByTestId('record-retire'))
  await screen.findByTestId('retired-badge')
  refuse = true
  await userEvent.click(screen.getByTestId('toast-action'))
  expect(await screen.findByText('Only its owner may restore it')).toBeInTheDocument()
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
})

test('a page without toasts deletes all the same, and says nothing', async () => {
  const { calls, sent } = platform()
  render(<PlatformProvider calls={calls}><RecordRetirement table="Task" row="T 1" name="Count the shelf" /></PlatformProvider>)
  await userEvent.click(await screen.findByTestId('record-retire'))
  expect(await screen.findByTestId('retired-badge')).toBeInTheDocument()
  expect(sent).toEqual([DELETED])
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  expect(screen.queryByTestId('record-retirement-error')).not.toBeInTheDocument()
  expect(await screen.findByTestId('record-reactivate')).toBeInTheDocument()
})

test('a record is deleted as it was read: its stamp goes with the delete', async () => {
  const { calls, sent, get } = platform()
  const read = get.getMockImplementation()!
  get.mockImplementation(async (path: string) => (path === recordPath('Task', 'T 1') ? { ...(await read(path)), updated_at: '2026-12-21T09:00:00.000Z' } : read(path)))
  render(<PlatformProvider calls={calls}><RecordRetirement table="Task" row="T 1" name="Count the shelf" /></PlatformProvider>)
  await userEvent.click(await screen.findByTestId('record-retire'))
  await screen.findByTestId('retired-badge')
  expect(sent).toEqual([['DELETE /api/table/Task/T%201?updated_at=2026-12-21T09%3A00%3A00.000Z', undefined]])
})

test('a reason given when the record was put away is said after who did it', async () => {
  page({ retired: true, reason: 'Entered twice' })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent(/^Deleted .+ by Priya Nair — Entered twice$/))
})

test('restoring puts it back in use, and the lists on the page read again', async () => {
  const onChange = vi.fn()
  const { sent } = page({ retired: true }, onChange)
  const restore = await screen.findByTestId('record-reactivate')
  expect(restore).toHaveTextContent(/^Restore$/)
  await userEvent.click(restore)
  await waitFor(() => expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument())
  expect(sent).toEqual([['/api/table/Task/T%201:reactivate', {}]])
  expect(screen.getByTestId('record-retire')).toBeInTheDocument()
  expect(screen.getByTestId('count')).toHaveTextContent('1')
  expect(onChange).toHaveBeenCalledTimes(1)
})

test('someone the server says may do neither sees who deleted it, and no way to change it', async () => {
  page({ retired: true, may: {}, person: { id: PRIYA, name: 'Priya Nair', can_open: false } })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Priya Nair'))
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
})

test('a record in use shows nothing to someone who may not delete it', async () => {
  const { get } = page({ may: {} })
  await waitFor(() => expect(get).toHaveBeenCalledWith(rowCapabilitiesPath('Task', 'T 1')))
  await waitFor(() => expect(screen.getByTestId('count')).toHaveTextContent('1'))
  expect(screen.queryByTestId('record-retirement')).not.toBeInTheDocument()
})

test("a refused delete is said in the platform's words, and the record stays in use", async () => {
  const { state } = page({ send: async () => { throw new PlatformRefusal('Tasks with open counts stay', 403, 'PermissionError') } })
  await userEvent.click(await screen.findByTestId('record-retire'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('Tasks with open counts stay')
  expect(state.retired).toBe(false)
  expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument()
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  expect(await screen.findByTestId('record-retire')).toBeEnabled()
})

test('a delete never answered says it failed', async () => {
  page({ send: async () => { throw new TypeError('Failed to fetch') } })
  await userEvent.click(await screen.findByTestId('record-retire'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent(/^Delete failed$/)
  expect(screen.queryByTestId('retired-badge')).not.toBeInTheDocument()
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
})

test('a refused restore says why; one never answered says it failed', async () => {
  let err: Error = new PlatformRefusal('View as is read-only', 403)
  page({ retired: true, send: async () => { throw err } })
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('View as is read-only')
  err = new TypeError('Failed to fetch')
  await userEvent.click(screen.getByTestId('record-reactivate'))
  await waitFor(() => expect(screen.getByTestId('record-retirement-error')).toHaveTextContent('Restore failed'))
  expect(screen.getByTestId('retired-badge')).toBeInTheDocument()
})

test('refused because someone else did it first, the page shows the record as it is now', async () => {
  const taken = async () => { made.state.retired = !made.state.retired; throw new PlatformRefusal('Task T 1 is already so', 417) }
  const made = page({ send: () => taken() })
  await userEvent.click(await screen.findByTestId('record-retire'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('Task T 1 is already so')
  expect(await screen.findByTestId('retired-badge')).toBeInTheDocument()
  // It was not this person's delete, so no Undo is offered for it.
  expect(screen.queryByTestId('deleted-notice')).not.toBeInTheDocument()
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retirement-error')).toHaveTextContent('Task T 1 is already so')
  expect(await screen.findByTestId('record-retire')).toBeInTheDocument()
})

test('each control that changes something sits where View as guards it', async () => {
  page()
  expect((await screen.findByTestId('record-retire')).closest('[data-writes]')).not.toBeNull()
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

test('deleted by a tester acting as someone names both', async () => {
  page({ retired: true, person: { id: PRIYA, name: 'Priya Nair', can_open: true, acting: { tester: { id: 'psn_madeupmadeupmadeupbb', name: 'Ravi Tester', can_open: false } } } })
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Priya Nair · by Ravi Tester (acting)'))
  expect(screen.queryByRole('link', { name: 'Ravi Tester' })).not.toBeInTheDocument()
})

test("the page's own refresh failing does not say the change failed", async () => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  page({}, () => { throw new Error('the list was not read') })
  await userEvent.click(await screen.findByTestId('record-retire'))
  await userEvent.click(await screen.findByTestId('record-reactivate'))
  expect(await screen.findByTestId('record-retire')).toBeInTheDocument()
  expect(screen.queryByTestId('record-retirement-error')).not.toBeInTheDocument()
  expect(said).toHaveBeenCalledTimes(2)
  said.mockRestore()
})

test('a record that could not be read says so', async () => {
  const { calls } = platform()
  render(<PlatformProvider calls={{ ...calls, get: async () => { throw new PlatformRefusal('No', 403) } }}><RecordRetirement table="Task" row="T 1" name="x" /></PlatformProvider>)
  expect(await screen.findByRole('alert')).toHaveTextContent('Whether this is deleted could not be read.')
})

test('names the platform fails to give leave the person unnamed, and the record is still shown as deleted', async () => {
  const { calls } = platform({ retired: true })
  const nameless = { ...calls, post: async () => { throw new PlatformRefusal('Internal server error', 500, 'ServerError') } } as PlatformCalls
  render(<PlatformProvider calls={nameless}><RecordRetirement table="Task" row="T 1" name="Count the shelf" /></PlatformProvider>)
  await waitFor(() => expect(screen.getByTestId('retired-notice')).toHaveTextContent('by Unnamed person'))
  expect(screen.getByTestId('retired-badge')).toHaveTextContent('Deleted')
})
