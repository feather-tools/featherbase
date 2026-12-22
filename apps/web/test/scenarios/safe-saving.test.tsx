// #1671: a package's form saves as safely as the Admin's. The page is the app's own small form for a Task, built on
// the kit's useRecordForm, signed in as the page's own client is (the tab's stored sign-in). In-process server; the
// socket is the realtime bridge, carrying the server's own events.
import { join, resolve } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach } from 'vitest'
import { Field, PlatformProvider, SaveNotice, SaveState, TextInput, pageCalls, signPageCallsAs, useRecordForm } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { createUserWithRole } from 'server/test/fixtures'
import { scenarioFor } from 'server/test/scenario'
import { bridgeRealtime } from '../realtime-bridge'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'core-forms')
const OTHER = join(resolve('../..'), 'test-apps/other')
const LONG = { timeout: 15_000 }
const TASK = `/api/table/${encodeURIComponent('other.task')}/TASK-SAFE`
let stopBridge: ReturnType<typeof bridgeRealtime> | undefined

afterEach(async () => {
  cleanup()
  stopBridge?.()
  stopBridge = undefined
  localStorage.removeItem('fc_token')
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** The app's own form: a Task's quantity, edited and saved through the kit. */
function TaskForm() {
  const form = useRecordForm<{ quantity?: number | null }>({ table: 'other.task', row: 'TASK-SAFE' })
  if (!form.record) return <p>Loading</p>
  return (
    <div>
      <SaveNotice form={form} />
      <Field label="Quantity" error={form.errors.quantity}>
        <TextInput value={form.values.quantity ?? ''} onChange={(e) => form.set('quantity', e.target.value === '' ? null : Number(e.target.value))} />
      </Field>
      <button onClick={() => void form.save()} disabled={!form.dirty || form.saving}>Save</button>
      <SaveState form={form} />
    </div>
  )
}

scenario("A Task edited on a package's page while someone else changes it", async ({ admin, createUser }, step) => {
  const theirQuantity = async (quantity: number) => {
    const row = await admin.get<Record<string, unknown>>(TASK)
    await admin.post('/api/save_row', { table: 'other.task', row: { ...row, quantity } })
  }
  const box = () => screen.getByLabelText<HTMLInputElement>('Quantity')
  const type = (value: string) => fireEvent.change(box(), { target: { value } })
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save' }))
  const state = () => screen.getByTestId('form-status')

  await step('a Task of the app "other" open for editing on the app\'s page', async () => {
    expect(await discoverPackages([OTHER])).toEqual([])
    await admin.post('/api/install_app', { name: 'other' })
    await admin.post('/api/save_row', { table: 'other.task', row: { row_id: 'TASK-SAFE', quantity: 1 } })
    const editor = await createUserWithRole(admin, createUser, { role: 'Safe Task Editor', table: 'other.task', can_read: true, can_write: true })
    stopBridge = bridgeRealtime()
    localStorage.setItem('fc_token', editor.token!)
    signPageCallsAs({ storedSignIn: true })
    render(<PlatformProvider calls={pageCalls}><TaskForm /></PlatformProvider>)
    await waitFor(() => expect(box()).toHaveValue('1'), LONG)
    await waitFor(() => expect(JSON.parse(document.documentElement.dataset.realtimeChannels ?? '[]')).toContain('row:other.task:TASK-SAFE'), LONG)
  })
  await step('the quantity is emptied and saved', () => { type(''); save() })
  await step("the quantity's box says what is wrong and the form is not saved", async () => {
    await waitFor(() => expect(box()).toHaveAttribute('aria-invalid', 'true'), LONG)
    expect(box()).toHaveAccessibleDescription(/./)
    expect(state()).toHaveTextContent('Not saved')
  })
  await step('a quantity is saved', () => { type('5'); save() })
  await step('the form says it is saved', async () => {
    await waitFor(() => expect(state()).toHaveTextContent('Saved'), LONG)
    expect(state()).not.toHaveTextContent('Not saved')
    expect(box()).not.toHaveAttribute('aria-invalid', 'true')
    expect((await admin.get<{ quantity: number }>(TASK)).quantity).toBe(5)
  })
  await step('someone else changes the quantity while the form has nothing unsaved', () => theirQuantity(6))
  await step('the form says the record was changed in another session and still shows its quantity', async () => {
    await screen.findByText('This record was changed in another session.', {}, LONG)
    expect(box()).toHaveValue('5')
  })
  await step('the form is refreshed', () => fireEvent.click(screen.getByRole('button', { name: 'Refresh' })))
  await step('it shows their quantity and is saved', async () => {
    await waitFor(() => expect(box()).toHaveValue('6'), LONG)
    expect(state()).not.toHaveTextContent('Not saved')
    expect(screen.queryByText(/changed in another session/)).toBeNull()
  })
  await step('the form has an unsaved quantity and someone else changes the Task', async () => {
    type('8')
    await theirQuantity(7)
  })
  await step('the form keeps the unsaved quantity and says the record was changed in another session', async () => {
    await screen.findByText('This record was changed in another session.', {}, LONG)
    expect(box()).toHaveValue('8')
    expect(state()).toHaveTextContent('Not saved')
  })
  await step('the unsaved quantity is saved anyway', () => save())
  await step('the save is refused and their quantity is kept', async () => {
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled(), LONG)
    expect(screen.getByText('This record was changed in another session.')).toBeVisible()
    expect(box()).toHaveValue('8')
    expect((await admin.get<{ quantity: number }>(TASK)).quantity).toBe(7)
  })
  await step('the form is refreshed and the person agrees to lose their changes', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(screen.getByRole('dialog')).toHaveTextContent('Refresh and lose your changes?')
    fireEvent.click(screen.getByRole('button', { name: 'Refresh and lose changes' }))
  })
  await step('it shows their quantity, with nothing unsaved', async () => {
    await waitFor(() => expect(box()).toHaveValue('7'), LONG)
    expect(state()).not.toHaveTextContent('Not saved')
    expect(screen.queryByText(/changed in another session/)).toBeNull()
  })
}, 90_000)
