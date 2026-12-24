import { tableSlug } from 'shared'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import type { Sql } from 'postgres'
import { invalidateMeta } from 'server/src/meta'
import { createUserWithRole } from 'server/test/fixtures'
import { test, expect, renderApp } from './pg-test'

// Printing — what the print page itself shows: the plain page, a format's
// wording, the default letterhead and the user's choice of another or none.

// The web lanes have no browser for the server's PDFs: the print path runs whole, up to the page it would make, which
// comes back as the file and is read as text. The PDF's bytes are the server's tests' (print-pdf.test.ts).
vi.mock('server/src/print', async (load) => ({
  ...await load<typeof import('server/src/print')>(),
  renderPdf: async (html: string) => Buffer.from(html),
}))

const DT = 'Pv Order'

async function setup(admin: TestClient, customer = 'Wayne Enterprises') {
  await admin.post('/api/table_def', {
    name: DT,
    id_pattern: 'prompt',
    columns: [
      { column_name: 'customer', column_type: 'Data', label: 'Customer' },
      { column_name: 'paid', column_type: 'Check', label: 'Paid' },
      { column_name: 'sent', column_type: 'Check', label: 'Sent' },
      { column_name: 'notes', column_type: 'Data', label: 'Notes' },
    ],
  })
  await admin.post('/api/save_row', { table: DT, row: { row_id: 'pv-1', customer, paid: true, sent: false } })
  await admin.post('/api/save_row', {
    table: 'Letter Head',
    row: { row_id: 'Pv Main', is_default: true, header_html: '<p>MAIN HEADER for {{ customer }}</p>', footer_html: '<p>MAIN FOOTER</p>' },
  })
  await admin.post('/api/save_row', {
    table: 'Letter Head',
    row: { row_id: 'Pv Branch', is_default: false, header_html: '<p>BRANCH HEADER</p>', footer_html: '' },
  })
}

const printUrl = () => `/featherbase/print/${encodeURIComponent(tableSlug(DT))}/pv-1`

test('the default letterhead appears on the print page without choosing one', async ({ admin }) => {
  await setup(admin)
  await renderApp(printUrl(), admin)
  expect(await screen.findByTestId('letter-head-header')).toHaveTextContent('MAIN HEADER for Wayne Enterprises')
  expect(screen.getByTestId('letter-head-footer')).toHaveTextContent('MAIN FOOTER')
  // A plain page: just the row, no menus or navigation around it.
  expect(screen.queryByTestId('top-bar')).toBeNull()
  expect(screen.getByTestId('print-field-customer')).toHaveTextContent('Wayne Enterprises')
  expect(screen.getByTestId('print-field-paid')).toHaveTextContent('Yes')
  expect(screen.getByTestId('print-field-sent')).toHaveTextContent('No')
  expect(screen.getByTestId('print-field-notes')).toHaveTextContent('—')
})

test('the user can choose another letterhead, or leave it off', async ({ admin }) => {
  await setup(admin)
  const user = userEvent.setup()
  await renderApp(printUrl(), admin)
  await screen.findByTestId('letter-head-header')

  await user.selectOptions(screen.getByTestId('letter-head-picker'), 'Pv Branch')
  await waitFor(() => expect(screen.getByTestId('letter-head-header')).toHaveTextContent('BRANCH HEADER'))
  expect(screen.getByTestId('letter-head-header')).not.toHaveTextContent('MAIN HEADER')

  await user.selectOptions(screen.getByTestId('letter-head-picker'), 'none')
  await waitFor(() => expect(screen.queryByTestId('letter-head-header')).toBeNull())
  expect(screen.queryByTestId('letter-head-footer')).toBeNull()
})

// SPEC: none yet (proposed in the audit report: "values print as text, not as markup") —
// suspected defect, see report. The server's PDF page escapes row values before
// filling a format; the browser print page puts them into the page as markup.
test('a value containing markup is shown as text on the print page, not run as markup', async ({ admin }) => {
  await setup(admin, '<img src="x" alt="injected" data-injected="1">')
  await admin.post('/api/save_row', {
    table: 'Print Format',
    row: { row_id: 'Pv Fmt', ref_table: DT, is_default: true, template: '<p>Order for {{ customer }}</p><p>Paid: {{ paid }}; Sent: {{ sent }}; Notes: {{ notes }}; Old: {{ no_such_column }}.</p>' },
  })
  await renderApp(printUrl(), admin)
  const body = await screen.findByTestId('print-format-body')
  expect(body.querySelector('[data-injected]')).toBeNull()
  expect(body).toHaveTextContent('<img src="x" alt="injected" data-injected="1">')
  expect(body).toHaveTextContent('Paid: Yes; Sent: No; Notes: ; Old: .')
})

// Moved from the deleted e2e/print-formats.spec.ts (PRN-002): two formats for
// one Table print differently, and the default one is used when none is named.
async function formats(admin: TestClient) {
  await setup(admin, 'Stark Industries')
  await admin.post('/api/save_row', {
    table: 'Print Format',
    row: { row_id: 'Pv Invoice', ref_table: DT, is_default: true, template: '<div data-testid="tpl-invoice"><h2>INVOICE</h2><p>Bill to: {{ customer }}</p></div>' },
  })
  await admin.post('/api/save_row', {
    table: 'Print Format',
    row: { row_id: 'Pv Receipt', ref_table: DT, is_default: false, template: '<div data-testid="tpl-receipt">RECEIPT — {{ customer }} paid</div>' },
  })
}

test('PRN-002: with no format named, the print page uses the default format, filled in', async ({ admin }) => {
  await formats(admin)
  await renderApp(printUrl(), admin)
  expect(await screen.findByTestId('print-format-body')).toHaveAttribute('data-format', 'Pv Invoice')
  expect(screen.getByTestId('tpl-invoice')).toHaveTextContent('Bill to: Stark Industries')
  expect(screen.getByTestId('print-view')).not.toHaveTextContent('RECEIPT')
})

test('PRN-002: picking another format prints its wording instead', async ({ admin }) => {
  await formats(admin)
  const user = userEvent.setup()
  await renderApp(printUrl(), admin)
  await screen.findByTestId('tpl-invoice')
  await user.selectOptions(screen.getByTestId('print-format-picker'), 'Pv Receipt')
  expect(await screen.findByTestId('tpl-receipt')).toHaveTextContent('RECEIPT — Stark Industries paid')
  expect(screen.queryByTestId('tpl-invoice')).toBeNull()
})

test('PRN-002: a format named in the address is the one printed', async ({ admin }) => {
  await formats(admin)
  await renderApp(`${printUrl()}?format=${encodeURIComponent('Pv Receipt')}`, admin)
  expect(await screen.findByTestId('tpl-receipt')).toHaveTextContent('RECEIPT — Stark Industries paid')
  expect(screen.queryByTestId('tpl-invoice')).toBeNull()
})

test('PRN-002: choosing Standard prints the layout made from the Table, not a format', async ({ admin }) => {
  await formats(admin)
  const user = userEvent.setup()
  await renderApp(printUrl(), admin)
  await screen.findByTestId('tpl-invoice')
  await user.selectOptions(screen.getByTestId('print-format-picker'), 'standard')
  expect(await screen.findByTestId('print-auto-layout')).toHaveTextContent('Stark Industries')
  expect(screen.queryByTestId('tpl-invoice')).toBeNull()
})

// PRN-001, moved down from e2e/print-view.spec.ts (#1080): reached from the
// form's Print action, the print view shows labels, values and child tables,
// with none of the app's chrome.
test('PRN-001: print view shows labels, values, and child tables with no chrome', async ({ admin }) => {
  const user = userEvent.setup()
  await admin.post('/api/table_def', {
    name: 'Pv Item',
    kind: 'sub_table',
    columns: [
      { column_name: 'product', column_type: 'Data' },
      { column_name: 'qty', column_type: 'Int' },
    ],
  })
  await admin.post('/api/table_def', {
    name: 'Pv Lined',
    id_pattern: 'prompt',
    columns: [
      { column_name: 'customer', column_type: 'Data', label: 'Customer' },
      { column_name: 'lines', column_type: 'Sub-table', row_table: 'Pv Item', label: 'Lines' },
    ],
  })
  await admin.post('/api/save_row', {
    table: 'Pv Lined',
    row: { row_id: 'prn-doc', customer: 'Wayne Enterprises', lines: [{ product: 'Widget', qty: 3 }, { product: 'Gadget', qty: 7 }] },
  })
  const app = await renderApp(`/featherbase/admin/table/${encodeURIComponent(tableSlug('Pv Lined'))}/row/prn-doc`, admin)
  await user.click(await screen.findByRole('button', { name: 'Record actions' }, { timeout: 8000 }))
  await user.click(await screen.findByTestId('form-print'))
  await waitFor(() =>
    expect((app.router as { state: { location: { pathname: string } } }).state.location.pathname)
      .toBe(`/featherbase/print/${tableSlug('Pv Lined')}/prn-doc`),
  )

  await screen.findByTestId('print-view', {}, { timeout: 8000 })
  expect(screen.queryByTestId('awesomebar')).toBeNull()
  expect(screen.queryByTestId('table-nav')).toBeNull()
  expect(screen.queryByTestId('top-bar')).toBeNull()
  expect(screen.queryByTestId('admin-sidebar')).toBeNull()
  expect(screen.getByTestId('print-docname')).toHaveTextContent('prn-doc')
  expect(screen.getByTestId('print-field-customer')).toHaveTextContent('Customer')
  expect(screen.getByTestId('print-field-customer')).toHaveTextContent('Wayne Enterprises')
  const lines = await screen.findByTestId('print-table-lines')
  expect(screen.getAllByTestId('print-table-row')).toHaveLength(2)
  expect(lines).toHaveTextContent('Widget')
  expect(lines).toHaveTextContent('Gadget')
})

test('a letterhead chosen and then set back to automatic prints the default again', async ({ admin }) => {
  await setup(admin)
  const user = userEvent.setup()
  await renderApp(printUrl(), admin)
  await screen.findByTestId('letter-head-header')
  await user.selectOptions(screen.getByTestId('letter-head-picker'), 'Pv Branch')
  await waitFor(() => expect(screen.getByTestId('letter-head-header')).toHaveTextContent('BRANCH HEADER'))
  await user.selectOptions(screen.getByTestId('letter-head-picker'), 'auto')
  await waitFor(() => expect(screen.getByTestId('letter-head-header')).toHaveTextContent('MAIN HEADER'))
})

test('a choice prints as its label, and a Sub-table with no rows says so', async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Pv Line', kind: 'sub_table', columns: [{ column_name: 'item', column_type: 'Data' }] })
  await admin.post('/api/table_def', {
    name: 'Pv Ticket',
    id_pattern: 'prompt',
    columns: [
      { column_name: 'stage', column_type: 'Choice', label: 'Stage', choices: 'open\nshut', choice_labels: { shut: 'Closed' } },
      { column_name: 'lines', column_type: 'Sub-table', label: 'Lines', row_table: 'Pv Line' },
    ],
  })
  await admin.post('/api/save_row', { table: 'Pv Ticket', row: { row_id: 'pt-1', stage: 'shut' } })
  await renderApp(`/featherbase/print/${encodeURIComponent(tableSlug('Pv Ticket'))}/pt-1`, admin)
  expect(await screen.findByTestId('print-field-stage', {}, { timeout: 8000 })).toHaveTextContent(/Closed$/)
  expect(screen.getByTestId('print-table-lines')).toHaveTextContent('No rows')
})

test('a row that does not exist says it cannot be loaded', async ({ admin }) => {
  await setup(admin)
  await renderApp(`/featherbase/print/${encodeURIComponent(tableSlug(DT))}/pv-gone`, admin)
  expect(await screen.findByText(`Cannot load ${DT} pv-gone`, {}, { timeout: 8000 })).toBeInTheDocument()
})

test('a format named in the address that the Table does not have prints the layout made from the Table', async ({ admin }) => {
  await formats(admin)
  await renderApp(`${printUrl()}?format=${encodeURIComponent('Pv Gone')}`, admin)
  expect(await screen.findByTestId('print-auto-layout', {}, { timeout: 8000 })).toHaveTextContent('Stark Industries')
  expect(screen.getByTestId('print-format-picker')).toHaveValue('standard')
})

test('a format with no wording prints an empty page body', async ({ admin }) => {
  await setup(admin)
  await admin.post('/api/save_row', { table: 'Print Format', row: { row_id: 'Pv Blank', ref_table: DT, is_default: true } })
  await renderApp(printUrl(), admin)
  expect(await screen.findByTestId('print-format-body', {}, { timeout: 8000 })).toBeEmptyDOMElement()
})

test('columns and a Sub-table stored with no label print under their column names', async ({ admin, db }) => {
  await admin.post('/api/table_def', { name: 'Pv Bare Line', kind: 'sub_table', columns: [{ column_name: 'item', column_type: 'Data' }] })
  await admin.post('/api/table_def', {
    name: 'Pv Bare',
    id_pattern: 'prompt',
    columns: [
      { column_name: 'customer', column_type: 'Data' },
      { column_name: 'lines', column_type: 'Sub-table', row_table: 'Pv Bare Line' },
    ],
  })
  await admin.post('/api/save_row', { table: 'Pv Bare', row: { row_id: 'pb-1', customer: 'Acme' } })
  // A label the database holds empty; the Table builder always writes one.
  await (db as Sql)`update column_def set label = null where parent = 'Pv Bare'`
  invalidateMeta()
  await renderApp(`/featherbase/print/${encodeURIComponent(tableSlug('Pv Bare'))}/pb-1`, admin)
  expect(await screen.findByTestId('print-field-customer', {}, { timeout: 8000 })).toHaveTextContent('customerAcme')
  expect(screen.getByTestId('print-table-lines')).toHaveTextContent(/^lines/)
})

/** Catches what the page saves; answers the saved files and the print addresses asked for. */
function catchDownloads() {
  const saved: Array<{ name: string; blob: Blob }> = []
  let blob: Blob | undefined
  vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => { blob = b as Blob; return 'blob:pdf' })
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: blob! }) })
  const asked = vi.spyOn(globalThis, 'fetch')
  const printed = () => asked.mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('/api/print/'))
  return { saved, printed }
}

test('the print page downloads its PDF with the kit\'s button, with the letterhead chosen there (#1662)', async ({ admin }) => {
  await setup(admin)
  const user = userEvent.setup()
  const { saved, printed } = catchDownloads()
  await renderApp(printUrl(), admin)
  await screen.findByTestId('letter-head-header')
  await user.selectOptions(screen.getByTestId('letter-head-picker'), 'Pv Branch')
  await user.click(screen.getByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(saved).toHaveLength(1), { timeout: 30_000 })
  expect([saved[0].name, saved[0].blob.type]).toEqual(['pv-1.pdf', 'application/pdf'])
  expect(printed()).toEqual([`/api/print/${encodeURIComponent(DT)}/pv-1?format=standard&letter_head=Pv+Branch`])
  const text = await saved[0].blob.text()
  expect(text).toContain('BRANCH HEADER')
  expect(text).not.toContain('MAIN HEADER')
  vi.restoreAllMocks()
}, 60_000)

test('the PDF is the page shown: someone who may not read print formats gets the plain layout they see (#1662)', async ({ admin, createUser }) => {
  await formats(admin)
  const reader = await createUserWithRole(admin, createUser, { role: 'Pv Reader', table: DT, tier: 'basic', can_read: true })
  const user = userEvent.setup()
  const { saved, printed } = catchDownloads()
  await renderApp(printUrl(), reader)
  expect(await screen.findByTestId('print-auto-layout')).toHaveTextContent('Stark Industries')
  expect(screen.queryByTestId('letter-head-header')).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'Download PDF' }))
  await waitFor(() => expect(saved).toHaveLength(1), { timeout: 30_000 })
  expect(printed()).toEqual([`/api/print/${encodeURIComponent(DT)}/pv-1?format=standard&letter_head=none`])
  const text = await saved[0].blob.text()
  expect(text).toContain('Stark Industries')
  expect(text).not.toContain('Bill to')
  expect(text).not.toContain('MAIN HEADER')
  vi.restoreAllMocks()
}, 60_000)

test('the print page names its record as a link that opens it', async ({ admin }) => {
  await setup(admin)
  await renderApp(printUrl(), admin)
  const name = within(await screen.findByTestId('print-docname')).getByRole('link', { name: 'pv-1' })
  expect(name).toHaveAttribute('href', expect.stringContaining('/row/pv-1'))
})

// #1707: the page shows each value as the Admin does, and as the server's PDF prints it.
test("the print page shows amounts, days and choices as the Admin does; a format's raw.<column> is as stored", async ({ admin }) => {
  await admin.post('/api/table_def', { name: 'Pv Bill Line', kind: 'sub_table', columns: [{ column_name: 'price', column_type: 'Currency' }] })
  await admin.post('/api/table_def', {
    name: 'Pv Bill',
    id_pattern: 'prompt',
    columns: [
      { column_name: 'amount', column_type: 'Currency', label: 'Amount' },
      { column_name: 'rate', column_type: 'Float', label: 'Rate' },
      { column_name: 'due', column_type: 'Date', label: 'Due' },
      { column_name: 'stage', column_type: 'Choice', label: 'Stage', choices: 'open\nshut', choice_labels: { shut: 'Closed' } },
      { column_name: 'lines', column_type: 'Sub-table', label: 'Lines', row_table: 'Pv Bill Line' },
    ],
  })
  await admin.post('/api/save_row', { table: 'Pv Bill', row: { row_id: 'pb-1', amount: 123456.5, rate: 0.125, due: '2026-12-22', stage: 'shut', lines: [{ price: 4200 }] } })
  await renderApp(`/featherbase/print/${encodeURIComponent(tableSlug('Pv Bill'))}/pb-1`, admin)
  expect(await screen.findByTestId('print-field-amount', {}, { timeout: 8000 })).toHaveTextContent(/₹1,23,456\.50$/)
  expect(screen.getByTestId('print-field-rate')).toHaveTextContent(/0\.13$/)
  expect(screen.getByTestId('print-field-due')).toHaveTextContent(/22-Dec-2026$/)
  expect(screen.getByTestId('print-field-stage')).toHaveTextContent(/Closed$/)
  expect(screen.getByTestId('print-table-lines')).toHaveTextContent('₹4,200.00')

  await admin.post('/api/save_row', { table: 'Print Format', row: { row_id: 'Pv Bill Slip', ref_table: 'Pv Bill', is_default: true, template: '<p>{{ amount }}|{{ raw.amount }}|{{ due }}|{{ stage }}|{{ raw.stage }}</p>' } })
  await renderApp(`/featherbase/print/${encodeURIComponent(tableSlug('Pv Bill'))}/pb-1`, admin)
  await waitFor(() => expect(screen.getAllByTestId('print-format-body').at(-1)).toHaveTextContent(/^₹1,23,456\.50\|123456\.50*\|22-Dec-2026\|Closed\|shut$/), { timeout: 8000 })
})
