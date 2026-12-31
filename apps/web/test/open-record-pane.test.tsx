// #1744: what the pane does as the record changes under it, or can't be read again, and where the keyboard is. Over the
// in-process server, on a page of no app's own: the pane belongs to the platform's bar.
import { act, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'
import { inAdmin, rowHref, withOpenRecord } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { grantRole, makeTable } from 'server/test/fixtures'
import { PlatformProvider, RecordPagesProvider, thisPageIsTheAdmin } from '@featherbase/ui-kit'
import { clearSession } from '../src/lib/api'
import { test, expect } from './pg-test'
import { barOver, closeBar, left, noRecordOpen, paneRoot, recordOpen } from './app-with-bar'

const APP = { name: 'planner', title: 'Planner' }
const LKS = withOpenRecord('/planner/', { table: 'Store', row: 'LKS' })
beforeEach(() => localStorage.clear())
afterEach(() => { closeBar(); clearSession(); vi.restoreAllMocks(); window.history.replaceState(null, '', '/') })

async function lakeside(admin: TestClient) {
  await makeTable(admin, { name: 'Store', id_pattern: 'prompt', title_column: 'store_name', columns: ['store_name', 'phone'] })
  await admin.post('/api/save_row', { table: 'Store', row: { row_id: 'LKS', store_name: 'Lakeside', phone: '214' } })
  window.history.replaceState(null, '', LKS)
  barOver(APP, admin)
  const record = await recordOpen(/^Lakeside/)
  await record.findByText('214')
  return record
}
const change = async (admin: TestClient, values: object) =>
  admin.post('/api/save_row', { table: 'Store', row: { ...await admin.get<object>('/api/table/Store/LKS'), ...values } })
/** The person comes back to the window, which reads everything shown again. */
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); document.dispatchEvent(new Event('visibilitychange')) })
const field = (value: string) => paneRoot().queryAllByText(value).filter((el) => el.tagName === 'DD')

test('someone reading sees a change made elsewhere, and its new name', async ({ admin }) => {
  await lakeside(admin)
  await change(admin, { phone: '999', store_name: 'Harbour' })
  await comeBack()
  await waitFor(() => expect(field('999')).toHaveLength(1), { timeout: 8000 })
  await recordOpen(/^Harbour/)
}, 30_000)

test('a record opened again shows what it holds now, not what it held the first time', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(record.getByRole('button', { name: 'Close' }))
  await noRecordOpen()
  await change(admin, { phone: '999' })
  const link = document.createElement('a')
  link.href = LKS
  document.body.append(link)
  fireEvent.click(link)
  link.remove()
  await recordOpen(/^Lakeside/)
  await waitFor(() => expect(field('999')).toHaveLength(1), { timeout: 8000 })
}, 30_000)

test("someone changing the record is told of another's change, and keeps what they typed", async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(await record.findByRole('button', { name: 'Edit' }))
  fireEvent.change(await record.findByRole('textbox', { name: /phone/i }), { target: { value: '220' } })
  await change(admin, { phone: '999' })
  await comeBack()
  await record.findByText('This record was changed in another session.', {}, { timeout: 8000 })
  expect(record.getByRole('textbox', { name: /phone/i })).toHaveValue('220')
}, 30_000)

test('Cancel after a save refused over another change shows the record as it is now', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(await record.findByRole('button', { name: 'Edit' }))
  fireEvent.change(await record.findByRole('textbox', { name: /phone/i }), { target: { value: '220' } })
  // The page never hears of this change: only the refused save tells it.
  await change(admin, { phone: '999' })
  fireEvent.click(record.getByRole('button', { name: 'Save' }))
  await record.findByText('This record was changed in another session.', {}, { timeout: 8000 })
  expect(record.getByRole('textbox', { name: /phone/i })).toHaveValue('220')
  fireEvent.click(record.getByRole('button', { name: 'Cancel' }))
  await waitFor(() => expect(field('999')).toHaveLength(1), { timeout: 8000 })
}, 30_000)

test('a record link in a form that covers the page opens in a new tab, still in the app, and the form stays', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(record.getByRole('button', { name: 'Close' }))
  await noRecordOpen()
  const form = document.createElement('dialog')
  form.innerHTML = '<a>Lakeside</a>'
  document.body.append(form)
  const link = form.querySelector('a')!
  link.href = LKS
  form.open = true
  const opened = vi.spyOn(window, 'open').mockReturnValue(null)
  fireEvent.click(link)
  // Beside the page it would be under the form, out of reach.
  expect(opened).toHaveBeenCalledWith(link.href, '_blank', 'noopener')
  expect(document.querySelector('featherbase-record')).toBeNull()
  form.open = false
  fireEvent.click(link)
  await recordOpen(/^Lakeside/)
  expect(opened).toHaveBeenCalledTimes(1)
  form.remove()
}, 30_000)

test('choosing the page the person is already on closes the record over it', async ({ admin }) => {
  const record = await lakeside(admin)
  window.location.hash = '#view=all'
  await noRecordOpen()
  const choose = (href: string) => {
    const link = document.createElement('a')
    link.setAttribute('href', href)
    document.body.append(link)
    fireEvent.click(link)
    link.remove()
  }
  const open = withOpenRecord(window.location.pathname + window.location.search + window.location.hash, { table: 'Store', row: 'LKS' })
  choose(open)
  await recordOpen(/^Lakeside/)
  // The record's own link leaves it open; the page's does not.
  choose(open)
  await recordOpen(/^Lakeside/)
  fireEvent.click(await record.findByRole('button', { name: 'Open Full Page' }))
  choose('#view=all')
  await noRecordOpen()
  expect(window.location.hash).toBe('#view=all')
}, 30_000)

test('a change that arrives as someone starts typing never replaces what they typed', async ({ admin }) => {
  const record = await lakeside(admin)
  await change(admin, { phone: '999' })
  // Every read of the record from here on takes its time, as on a slow connection.
  const bridge = globalThis.fetch
  const waiting: (() => void)[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if (/\/api\/table\/Store\/LKS$/.test(url)) await new Promise<void>((go) => waiting.push(go))
    return bridge(input, init)
  })
  const answer = () => act(async () => { for (const go of waiting.splice(0)) go(); await new Promise((r) => setTimeout(r, 150)) })
  await comeBack()
  await waitFor(() => expect(waiting.length).toBeGreaterThan(0), { timeout: 8000 })
  await answer()
  fireEvent.click(await record.findByRole('button', { name: 'Edit' }))
  fireEvent.change(await record.findByRole('textbox', { name: /phone/i }), { target: { value: '220' } })
  await answer()
  expect(record.getByRole('textbox', { name: /phone/i })).toHaveValue('220')
}, 30_000)

test('Cancel puts back what the record holds, with nothing asked of the server', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(await record.findByRole('button', { name: 'Edit' }))
  fireEvent.change(await record.findByRole('textbox', { name: /phone/i }), { target: { value: '220' } })
  fireEvent.click(record.getByRole('button', { name: 'Cancel' }))
  expect(field('214')).toHaveLength(1)
  fireEvent.click(record.getByRole('button', { name: 'Close' }))
  await noRecordOpen()
}, 30_000)

test('a read that fails later leaves the record as it was', async ({ admin }) => {
  await lakeside(admin)
  const bridge = globalThis.fetch
  let failed = 0
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (!String(input instanceof Request ? input.url : input).includes('/api/table/Store/LKS')) return bridge(input, init)
    failed++
    return new Response(JSON.stringify({ error: { type: 'InternalError', message: 'Something broke' } }), { status: 500 })
  })
  await comeBack()
  await waitFor(() => expect(failed).toBeGreaterThan(0), { timeout: 8000 })
  await new Promise((r) => setTimeout(r, 200))
  await recordOpen(/^Lakeside/)
  expect(paneRoot().queryByText(/You can't see this record/)).toBeNull()
  expect(field('214')).toHaveLength(1)
}, 30_000)

test('Escape still closes the record after a button that went away took the focus with it', async ({ admin }) => {
  const record = await lakeside(admin)
  const full = record.getByRole('button', { name: 'Open Full Page' })
  full.focus()
  fireEvent.click(full)
  const shadow = document.querySelector('featherbase-record')!.shadowRoot!
  await waitFor(() => expect(shadow.activeElement?.tagName).toBe('ASIDE'))
  fireEvent.keyDown(shadow.activeElement!, { key: 'Escape' })
  await noRecordOpen()
}, 30_000)

test('Escape closes the record after a save too', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(await record.findByRole('button', { name: 'Edit' }))
  fireEvent.change(await record.findByRole('textbox', { name: /phone/i }), { target: { value: '220' } })
  const save = record.getByRole('button', { name: 'Save' })
  save.focus()
  fireEvent.click(save)
  await waitFor(() => expect(field('220')).toHaveLength(1), { timeout: 8000 })
  const shadow = document.querySelector('featherbase-record')!.shadowRoot!
  await waitFor(() => expect(shadow.activeElement?.tagName).toBe('ASIDE'))
}, 30_000)

test('Escape puts a menu inside the pane away, and only the menu', async ({ admin }) => {
  const record = await lakeside(admin)
  fireEvent.click(await record.findByRole('button', { name: /^Follow/ }))
  fireEvent.keyDown(await record.findByRole('menu'), { key: 'Escape' })
  await waitFor(() => expect(record.queryByRole('menu')).toBeNull())
  await recordOpen(/^Lakeside/)
}, 30_000)

test('closing leaves the focus where the person has it on the page', async ({ admin }) => {
  await lakeside(admin)
  const search = document.createElement('input')
  document.body.append(search)
  search.focus()
  act(() => { window.history.pushState(null, '', '/planner/jobs') })
  await noRecordOpen()
  expect(search).toHaveFocus()
  search.remove()
}, 30_000)

test("the record's page in the Admin opens in place of the app, or in a tab of its own", async ({ admin }) => {
  const record = await lakeside(admin)
  const link = await record.findByRole('link', { name: 'Open In The Admin' }, { timeout: 8000 })
  expect(link).toHaveAttribute('href', inAdmin(rowHref('Store', 'LKS')))
  // The browser's own: it opens the tab.
  const stop = (e: Event) => { stopped.push(e.defaultPrevented); e.preventDefault() }
  const stopped: boolean[] = []
  window.addEventListener('click', stop)
  fireEvent.click(link, { metaKey: true })
  expect([stopped, left]).toEqual([[false], []])
  fireEvent.click(link)
  window.removeEventListener('click', stop)
  await waitFor(() => expect(left).toEqual([inAdmin(rowHref('Store', 'LKS'))]))
}, 30_000)

test('a linked record the person may not read is neutral words, and one the app has a page for opens there', async ({ admin, createUser }) => {
  await makeTable(admin, { name: 'Region', id_pattern: 'prompt', title_column: 'region_name', columns: ['region_name'] })
  await admin.post('/api/save_row', { table: 'Region', row: { row_id: 'WST', region_name: 'West' } })
  await admin.post('/api/table_def', { name: 'Store', id_pattern: 'prompt', title_column: 'store_name', columns: [
    { column_name: 'store_name', column_type: 'Data' }, { column_name: 'region', label: 'Region', column_type: 'Reference', reference_table: 'Region' },
  ] })
  await admin.post('/api/save_row', { table: 'Store', row: { row_id: 'LKS', store_name: 'Lakeside', region: 'WST' } })
  await grantRole(admin, { role: 'Store Reader', table: 'Store', can_read: true })
  window.history.replaceState(null, '', LKS)
  // The app's own screens say where they open a region. This process has the Admin's code in it too; the page has not.
  thisPageIsTheAdmin(false)
  const app = render(<PlatformProvider calls={{} as never}><RecordPagesProvider pageFor={(table, row) => (table === 'Region' ? `/planner/regions/${row}` : undefined)}><p>Planner</p></RecordPagesProvider></PlatformProvider>)
  barOver(APP, admin)
  const record = await recordOpen(/^Lakeside/)
  expect(await record.findByRole('link', { name: /West/ }, { timeout: 8000 })).toHaveAttribute('href', '/planner/regions/WST')
  barOver(APP, await createUser({ email: 'store-reader@example.test', roles: ['Store Reader'] }))
  const theirs = await recordOpen(/^Lakeside/)
  await theirs.findByText('Not visible to you', {}, { timeout: 8000 })
  expect(theirs.queryByRole('link', { name: /West/ })).toBeNull()
  app.unmount()
  thisPageIsTheAdmin()
}, 40_000)

test("a person's new name is read again wherever the open record shows it", async ({ admin, createUser }) => {
  const other = await createUser({ email: 'renamed@example.test', roles: [] })
  await admin.post('/api/save_row', { table: 'Person', row: { ...await admin.get<object>(`/api/table/Person/${other.user}`), full_name: 'Asha Before' } })
  window.history.replaceState(null, '', withOpenRecord('/planner/', { table: 'Person', row: other.user! }))
  barOver(APP, admin)
  await recordOpen(/^Asha Before/)
  await admin.post('/api/save_row', { table: 'Person', row: { ...await admin.get<object>(`/api/table/Person/${other.user}`), full_name: 'Asha After' } })
  await comeBack()
  await recordOpen(/^Asha After/)
}, 40_000)
