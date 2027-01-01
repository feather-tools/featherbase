// TLC-J1 / TLC-J2 (table lifecycle). The rule these journeys hold (TLC-H2):
// after the entry point a journey never navigates by address. Every step is
// reached by clicking what a person would click — a test that renders
// `/…/new` directly proves the form works and says nothing about whether
// anyone could have opened it (#247).
import { tableSlug } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { test, expect, renderApp } from './pg-test'
import { openListMenu } from './list-menus'

const NOTE = 'Journey Lifecycle Note'
const REF = 'Journey Lifecycle Ref'
const SUB = 'Journey Lifecycle Line'
const LIST = `/featherbase/admin/table/${tableSlug(NOTE)}`
const here = (r: { router: unknown }) =>
  (r.router as { state: { location: { pathname: string } } }).state.location.pathname

test('TLC-J1 / TLC-R1 / TLC-I1: declare a table, then reach its first row by clicking — never by address', async ({ admin }) => {
  const user = userEvent.setup()
  // J1.1 — the journey's one and only navigation by address.
  const app = await renderApp('/featherbase/admin/new-table', admin)
  await user.type(await screen.findByTestId('dt-name', {}, { timeout: 8000 }), NOTE)
  const row = screen.getByTestId('dt-fields').querySelector<HTMLElement>('tbody tr[data-columnrow]')!
  await user.type(row.querySelector<HTMLInputElement>('[data-rowfield=column_name]')!, 'body')
  await user.type(row.querySelector<HTMLInputElement>('[data-rowfield=label]')!, 'Body')
  const inList = row.querySelector<HTMLInputElement>('[data-rowfield=in_list_view]')!
  if (!inList.checked) await user.click(inList)
  await user.click(screen.getByTestId('dt-create'))

  // The round trip closes on the Table, not the builder.
  await screen.findByTestId('list-view', {}, { timeout: 10_000 })
  expect(here(app)).toBe(LIST)
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('0 total'))

  // J1.2 — Report and Import sit behind the toolbar's disclosures; New is in the toolbar.
  await openListMenu('Views')
  expect(await screen.findByTestId('open-report')).toBeInTheDocument()
  await openListMenu('Views')
  await openListMenu('List actions')
  expect(await screen.findByTestId('open-import')).toBeInTheDocument()
  await openListMenu('List actions')
  expect(screen.getByTestId('list-new')).toBeInTheDocument()
  // The empty Table offers the same way forward inline.
  expect(await screen.findByTestId('list-empty-new')).toBeInTheDocument()

  // J1.3 — click New. From here on, only clicks.
  await user.click(screen.getByTestId('list-new'))
  await waitFor(() => expect(here(app)).toBe(`${LIST}/new`))
  expect(await screen.findByTestId('form-view')).toBeInTheDocument()
  const body = await waitFor(() => {
    const el = document.querySelector<HTMLInputElement>('[data-field="body"]')
    expect(el).not.toBeNull()
    return el!
  })

  // J1.4 — the form stops being "New document" and becomes a row of its own.
  expect(screen.getByTestId('form-status')).toHaveTextContent('New document')
  await user.type(body, 'the first note')
  await user.click(screen.getByTestId('form-save'))
  await waitFor(() => expect(screen.getByTestId('form-status')).toHaveTextContent('Saved'), { timeout: 8000 })
  expect(here(app)).not.toBe(`${LIST}/new`)

  // J1.5 — back to the list through the breadcrumb.
  await user.click(within(screen.getByTestId('breadcrumbs')).getByText(NOTE))
  await waitFor(() => expect(here(app)).toBe(LIST))
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('1 total'))
  expect(screen.getByTestId('list-rows')).toHaveTextContent('the first note')
}, 30_000)

test('TLC-R1.settings: a settings Table opens its single row and offers no create affordance', async ({ admin }) => {
  await renderApp('/featherbase/admin/table/system-settings', admin)
  expect(await screen.findByTestId('form-view', {}, { timeout: 8000 })).toBeInTheDocument()
  expect(screen.queryByTestId('list-new')).not.toBeInTheDocument()
})

test('TLC-R1.sub_table: a child Table reached directly offers no create affordance', async ({ admin }) => {
  // A child row exists only inside a parent: the server refuses a direct
  // insert, so an affordance here could only produce an error.
  await admin.post('/api/table_def', { name: SUB, kind: 'sub_table', columns: [{ column_name: 'line', column_type: 'Data' }] })
  await renderApp(`/featherbase/admin/table/${tableSlug(SUB)}`, admin)
  expect(await screen.findByTestId('list-view', {}, { timeout: 8000 })).toBeInTheDocument()
  await screen.findByTestId('list-total')
  expect(screen.queryByTestId('list-new')).not.toBeInTheDocument()
  expect(screen.queryByTestId('list-empty-new')).not.toBeInTheDocument()
})

async function seedNotes(admin: Parameters<typeof renderApp>[1]) {
  await admin.post('/api/table_def', { name: NOTE, id_pattern: 'prompt', columns: [{ column_name: 'body', column_type: 'Data' }] })
  await admin.post('/api/table_def', { name: REF, id_pattern: 'prompt', columns: [{ column_name: 'note', column_type: 'Reference', reference_table: NOTE }] })
  await admin.post('/api/save_row', { table: NOTE, row: { row_id: 'note-1', body: 'spoken for' } })
  await admin.post('/api/save_row', { table: NOTE, row: { row_id: 'note-2', body: 'a mistake' } })
  await admin.post('/api/save_row', { table: REF, row: { row_id: 'ref-1', note: 'note-1' } })
}

// #1966: the Table keeps what is deleted from it, so Delete asks nothing: what is said afterwards names the row and
// offers Undo.
test('TLC-J2 / TLC-R4: a row is deleted from its own form without a question; what is said names it, and Undo brings it back', async ({ admin }) => {
  await seedNotes(admin)
  const user = userEvent.setup()
  const app = await renderApp(`${LIST}/row/note-2`, admin)

  // J2.1 — Record actions holds Rename and Delete.
  await user.click(await screen.findByRole('button', { name: 'Record actions' }, { timeout: 8000 }))
  expect(await screen.findByTestId('form-rename')).toBeInTheDocument()
  expect(screen.getByTestId('form-delete')).toBeInTheDocument()

  // J2.2 — Delete asks nothing: on the list, the row gone, the total moved, and the row named in what is said.
  await user.click(screen.getByTestId('form-delete'))
  expect(screen.queryByTestId('delete-row-dialog')).not.toBeInTheDocument()
  await waitFor(() => expect(here(app)).toBe(LIST), { timeout: 8000 })
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('1 total'))
  expect(screen.getByTestId('list-rows')).not.toHaveTextContent('a mistake')
  expect(await screen.findByTestId('deleted-notice')).toHaveTextContent(/^“a mistake” deleted$/)

  // J2.3 — Undo: the row is back in the list.
  await user.click(screen.getByTestId('toast-action'))
  await waitFor(() => expect(screen.getByTestId('list-total')).toHaveTextContent('2 total'), { timeout: 8000 })
  expect(screen.getByTestId('list-rows')).toHaveTextContent('a mistake')
  expect(await admin.get(`/api/table/${encodeURIComponent(NOTE)}/note-2`)).toMatchObject({ body: 'a mistake', retired_at: null })
})

// #1966: a row another row links to was refused; it is kept now, so nothing is broken by deleting it.
test('TLC-R3.referenced: deleting a referenced row is not refused: it is kept, and the row linking to it still does', async ({ admin }) => {
  await seedNotes(admin)
  const user = userEvent.setup()
  const app = await renderApp(`${LIST}/row/note-1`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }, { timeout: 8000 }))
  await user.click(await screen.findByTestId('form-delete'))
  await waitFor(() => expect(here(app)).toBe(LIST), { timeout: 8000 })
  expect(screen.queryByTestId('delete-row-error')).not.toBeInTheDocument()
  expect(await screen.findByTestId('deleted-notice')).toHaveTextContent(/^“spoken for” deleted$/)
  const kept = await admin.get<{ body: string; retired_at: string | null }>(`/api/table/${encodeURIComponent(NOTE)}/note-1`)
  expect(kept.body).toBe('spoken for')
  expect(kept.retired_at).not.toBeNull()
  expect(await admin.get(`/api/table/${encodeURIComponent(REF)}/ref-1`)).toMatchObject({ note: 'note-1' })
})

// One of the platform's own records is not kept when deleted, so a row linking to it still holds it.
test("TLC-R3.referenced: deleting one of the platform's own records that a row links to is refused in the dialog, naming what holds it", async ({ admin }) => {
  await admin.post('/api/save_row', { table: 'Letter Head', row: { row_id: 'Journey Head', header_html: 'Journey letterhead' } })
  await admin.post('/api/table_def', { name: REF, id_pattern: 'prompt', columns: [{ column_name: 'head', column_type: 'Reference', reference_table: 'Letter Head' }] })
  await admin.post('/api/save_row', { table: REF, row: { row_id: 'ref-1', head: 'Journey Head' } })
  const user = userEvent.setup()
  const address = `/featherbase/admin/table/${tableSlug('Letter Head')}/row/${encodeURIComponent('Journey Head')}`
  const app = await renderApp(address, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }, { timeout: 8000 }))
  await user.click(await screen.findByTestId('form-delete'))
  const dialog = await screen.findByTestId('delete-row-dialog')
  expect(dialog).toHaveTextContent('Delete Letter Head: Journey letterhead?')
  expect(dialog).toHaveTextContent('This cannot be undone')
  await user.click(within(dialog).getByTestId('delete-row-confirm'))
  expect(await screen.findByTestId('delete-row-error', {}, { timeout: 8000 })).toHaveTextContent('ref-1')
  expect(decodeURIComponent(here(app))).toBe(decodeURIComponent(address))
  expect(await admin.get(`/api/table/${encodeURIComponent('Letter Head')}/${encodeURIComponent('Journey Head')}`)).toMatchObject({ row_id: 'Journey Head', retired_at: null })
})
