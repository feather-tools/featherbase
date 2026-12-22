// #1671: the kit's record form, on a stand-in client: what the scenario on a real server cannot time. Made-up paths.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { Field, PlatformProvider, SaveState, TextInput, useRecordForm, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

const ROW = '/api/table/shelves.bin/BIN-1'
const at = (minute: number) => `2026-12-22T10:0${minute}:00.000Z`

/** A client whose reads wait until the test answers them; a save answers at once with the row it was sent, restamped. */
function server() {
  const reads: Array<(row: unknown) => void> = []
  const saves: unknown[] = []
  const calls: PlatformCalls = {
    get: <T,>() => new Promise<T>((resolve) => { reads.push(resolve as (row: unknown) => void) }),
    post: async <T,>(_path: string, body?: unknown) => {
      saves.push(body)
      return { ...(body as { row: object }).row, updated_at: at(5) } as T
    },
    patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
    upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, reads, saves }
}

function BinForm() {
  const form = useRecordForm<{ label?: string }>({ table: 'shelves.bin', row: 'BIN-1' })
  if (!form.record) return null
  return <>
    <Field label="Label"><TextInput value={form.values.label ?? ''} onChange={(e) => form.set('label', e.target.value)} /></Field>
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
