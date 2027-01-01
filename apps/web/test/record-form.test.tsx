// #1671: the kit's record form, on a stand-in client: what the scenario on a real server cannot time. Made-up paths.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Field, PlatformProvider, SaveNotice, SaveState, TextInput, useRecordForm, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

const ROW = '/api/table/shelves.bin/BIN-1'
const at = (minute: number) => `2026-12-22T10:0${minute}:00.000Z`

/** A client whose reads wait until the test answers them. A save answers with the row it was sent, restamped: at
 *  once, or when the test lets it (`held`), or it is refused with `refuse`. */
function server({ held = false, refuse }: { held?: boolean; refuse?: { status: number; message: string } } = {}) {
  const reads: Array<(row: unknown) => void> = []
  const saves: unknown[] = []
  const answers: Array<() => void> = []
  const calls: PlatformCalls = {
    // an Error given as the answer fails the read
    get: <T,>() => new Promise<T>((resolve, reject) => { reads.push((row) => (row instanceof Error ? reject(row) : resolve(row as T))) }),
    post: async <T,>(_path: string, body?: unknown) => {
      saves.push(body)
      if (held) await new Promise<void>((resolve) => answers.push(resolve))
      if (refuse) throw Object.assign(new Error(refuse.message), { status: refuse.status })
      return { ...(body as { row: object }).row, updated_at: at(5) } as T
    },
    patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, reads, saves, answers }
}

function BinForm({ row = 'BIN-1' }: { row?: string }) {
  const form = useRecordForm<{ label?: string; note?: string }>({ table: 'shelves.bin', row })
  if (!form.record) return null
  return <>
    <SaveNotice form={form} />
    <Field label="Label"><TextInput value={form.values.label ?? ''} onChange={(e) => form.set('label', e.target.value)} /></Field>
    <Field label="Note"><TextInput value={form.values.note ?? ''} onChange={(e) => form.set('note', e.target.value)} /></Field>
    <button onClick={() => void form.save()}>Save</button>
    <SaveState form={form} />
  </>
}

const leaving = () => {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

test('leaving or reloading asks first only while there are unsaved edits', async () => {
  const { calls, reads } = server()
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  expect(leaving()).toBe(false)
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  expect(leaving()).toBe(true)
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Cold' } })
  expect(leaving()).toBe(false)
})

test("a save sends the record's stamp, and a read that left before the save does not undo it", async () => {
  const { calls, reads, saves } = server()
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  await waitFor(() => expect(screen.getByTestId('form-status')).toHaveTextContent('Saved'))
  expect(saves).toEqual([{ table: 'shelves.bin', row: { row_id: 'BIN-1', label: 'Frozen', updated_at: at(1) } }])
  // the read the save asked for comes back with the version from before it
  await act(async () => { reads[1]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  expect(screen.getByLabelText('Label')).toHaveValue('Frozen')
  expect(screen.getByTestId('form-status')).not.toHaveTextContent('Not saved')
})

test('what is typed while a save is on its way stays, unsaved', async () => {
  const { calls, reads, answers } = server({ held: true })
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', note: '', updated_at: at(1) }) })
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  fireEvent.change(screen.getByLabelText('Note'), { target: { value: 'Top shelf' } })
  await act(async () => { answers[0]() })
  expect(screen.getByLabelText('Label')).toHaveValue('Frozen')
  expect(screen.getByLabelText('Note')).toHaveValue('Top shelf')
  expect(screen.getByTestId('form-status')).toHaveTextContent('Not saved')
})

test("a refusal that is not about someone else's change says the platform's words", async () => {
  const { calls, reads } = server({ refuse: { status: 409, message: 'Shelves was upgraded. Reload its current client.' } })
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Shelves was upgraded. Reload its current client.')
  expect(screen.queryByText(/changed in another session/)).toBeNull()
  expect(screen.getByLabelText('Label')).toHaveValue('Frozen')
})

test('a form moved to another row shows that row, not the last one', async () => {
  const { calls, reads } = server()
  const { rerender } = render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(3) }) })
  rerender(<PlatformProvider calls={calls}><BinForm row="BIN-2" /></PlatformProvider>)
  await act(async () => { reads[1]({ row_id: 'BIN-2', label: 'Dry', updated_at: at(1) }) })
  expect(screen.getByLabelText('Label')).toHaveValue('Dry')
  expect(screen.getByTestId('form-status')).not.toHaveTextContent('Not saved')
})

test('Refresh with unsaved edits asks first; keeping them keeps what was typed', async () => {
  const { calls, reads } = server()
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  // someone else's version, read once the row's event is heard
  act(() => { window.dispatchEvent(new Event('focus')) })
  await act(async () => { reads[1]({ row_id: 'BIN-1', label: 'Dry', updated_at: at(2) }) })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('What you typed here will be lost')
  fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(screen.getByLabelText('Label')).toHaveValue('Frozen')
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh and lose changes' }))
  await act(async () => { reads[2]?.({ row_id: 'BIN-1', label: 'Dry', updated_at: at(2) }) })
  expect(screen.getByLabelText('Label')).toHaveValue('Dry')
})

test("Refresh whose read fails keeps what was typed and the notice", async () => {
  const { calls, reads } = server()
  render(<PlatformProvider calls={calls}><BinForm /></PlatformProvider>)
  await act(async () => { reads[0]({ row_id: 'BIN-1', label: 'Cold', updated_at: at(1) }) })
  fireEvent.change(screen.getByLabelText('Label'), { target: { value: 'Frozen' } })
  act(() => { window.dispatchEvent(new Event('focus')) })
  await act(async () => { reads[1]({ row_id: 'BIN-1', label: 'Dry', updated_at: at(2) }) })
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
  fireEvent.click(screen.getByRole('button', { name: 'Refresh and lose changes' }))
  await act(async () => { reads[2](new Error('offline')) })
  expect(screen.getByLabelText('Label')).toHaveValue('Frozen')
  expect(screen.getByText('This record was changed in another session.')).toBeInTheDocument()
})

test('a save asked for before the record has come saves nothing', async () => {
  const { calls, saves } = server()
  let form!: ReturnType<typeof useRecordForm>
  function Bin() { form = useRecordForm({ table: 'shelves.bin', row: 'BIN-1' }); return null }
  render(<PlatformProvider calls={calls}><Bin /></PlatformProvider>)
  expect(await form.save()).toBe(false)
  expect(saves).toEqual([])
})
