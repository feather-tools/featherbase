// The UI kit's field for any column (#1670), with a fake client: what a package's page draws for a column of one of its
// Tables, as the Admin's form draws it. Naming the Table and the column is enough; the kit reads the Table's details.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { ColumnControl, ColumnField, PlatformProvider, fmtCurrency, type PlatformCalls, type PlatformUpload } from '@featherbase/ui-kit'

afterEach(cleanup)

const VISIT_META = {
  name: 'visits.visit',
  title_column: 'title',
  columns: [
    { column_name: 'title', label: 'Title', column_type: 'Data', reqd: true, description: 'What the visit is for' },
    { column_name: 'visit_date', label: 'Date', column_type: 'Date' },
    { column_name: 'kind', label: 'Kind', column_type: 'Choice', choices: 'inspect\nrepair', choice_labels: { inspect: 'Inspection', repair: 'Repair' } },
    { column_name: 'done', label: 'Done', column_type: 'Check' },
    { column_name: 'hours', label: 'Hours', column_type: 'Float' },
    { column_name: 'notes', label: 'Notes', column_type: 'Long Text' },
    { column_name: 'code', label: 'Code', column_type: 'Data', read_only: true },
    { column_name: 'site', label: 'Site', column_type: 'Reference', reference_table: 'visits.site' },
    { column_name: 'lead', label: 'Lead', column_type: 'Reference', reference_table: 'Person' },
    { column_name: 'photo', label: 'Photo', column_type: 'Attach Image' },
    { column_name: 'fee', label: 'Fee', column_type: 'Currency' },
    { column_name: 'checked_on', label: 'Checked on', column_type: 'Date', read_only: true },
    { column_name: 'cost_price', label: 'Cost price', column_type: 'Currency' },
  ],
  // What this person may read: the meta lists every column, and these apart.
  readable_columns: ['title', 'visit_date', 'kind', 'done', 'hours', 'notes', 'code', 'site', 'lead', 'photo', 'fee', 'checked_on'],
}
const SITE_META = { name: 'visits.site', title_column: 'site_name', columns: [{ column_name: 'site_name', column_type: 'Data' }] }

/** The instance's display settings, as /api/settings answers anyone signed in. */
const SETTINGS = { app_name: 'Featherbase', date_format: 'dd-mon-yyyy', currency: 'USD', currency_precision: 2, float_precision: 1 }

function client() {
  const reads: string[] = []
  const uploads: PlatformUpload[] = []
  const calls: PlatformCalls = {
    get: async <T,>(path: string) => {
      reads.push(path)
      if (path === '/api/table/visits.visit:meta') return VISIT_META as T
      if (path === '/api/table/visits.site:meta') return SITE_META as T
      if (path === '/api/settings') return SETTINGS as T
      if (path.startsWith('/api/table/visits.site?')) return { data: [{ row_id: 'S-1', site_name: 'North Yard' }] } as T
      if (path.startsWith('/api/people/pick')) return { people: [{ row_id: 'psn_aaaaaaaaaaaaaaaaaaaa', label: 'Asha Rao' }] } as T
      throw new Error(`unexpected read ${path}`)
    },
    post: async <T,>() => ({ names: {} }) as T,
    put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T,
    upload: async <T,>(upload: PlatformUpload) => { uploads.push(upload); return { file_url: '/private/files/0123456789abcdef_gate.png' } as T },
    download: async () => ({ blob: new Blob([]), name: null }),
  }
  return { calls, reads, uploads }
}

/** A field holding its own value, as a page's form would. */
function Held({ column, start = null as unknown, changed = vi.fn(), ...props }: { column: string; start?: unknown; changed?: (value: unknown) => void; error?: string; row?: string }) {
  const [value, setValue] = useState<unknown>(start)
  return <ColumnField table="visits.visit" column={column} value={value} onChange={(next) => { setValue(next); changed(next) }} {...props} />
}

function draw(field: React.ReactNode) {
  const fake = client()
  render(<PlatformProvider calls={fake.calls}>{field}</PlatformProvider>)
  return fake
}

test("naming the Table and the column is enough: the field reads the Table's details and shows the column's label, required mark and description", async () => {
  const { reads } = draw(<Held column="title" />)
  const box = await screen.findByRole('textbox', { name: /Title/ })
  expect(reads).toContain('/api/table/visits.visit:meta')
  expect(screen.getByText('*')).toBeInTheDocument()
  expect(box).toHaveAccessibleDescription('What the visit is for')
})

test('the error the server gave the column is shown under it', async () => {
  draw(<Held column="title" error="Title is required" />)
  expect(await screen.findByText('Title is required')).toBeInTheDocument()
})

test('a Data column is a text box; emptying it gives no value', async () => {
  const changed = vi.fn()
  draw(<Held column="title" start="Gate" changed={changed} />)
  const box = await screen.findByRole('textbox', { name: /Title/ })
  fireEvent.change(box, { target: { value: '' } })
  expect(changed).toHaveBeenLastCalledWith(null)
})

test('a Date column is a date box, and gives the date as the server stores it', async () => {
  const changed = vi.fn()
  draw(<Held column="visit_date" changed={changed} />)
  await waitFor(() => expect(document.querySelector('input[type=date]')).toBeInTheDocument())
  fireEvent.change(document.querySelector('input[type=date]')!, { target: { value: '2026-12-24' } })
  expect(changed).toHaveBeenLastCalledWith('2026-12-24')
})

test("a Choice column offers its choices by their labels, and gives the choice's own value", async () => {
  const changed = vi.fn()
  draw(<Held column="kind" changed={changed} />)
  const box = await screen.findByRole('combobox', { name: 'Kind' })
  expect([...box.querySelectorAll('option')].map((o) => o.textContent)).toEqual(['', 'Inspection', 'Repair'])
  fireEvent.change(box, { target: { value: 'inspect' } })
  expect(changed).toHaveBeenLastCalledWith('inspect')
})

test('a Check column is a tick box', async () => {
  const changed = vi.fn()
  draw(<Held column="done" changed={changed} />)
  fireEvent.click(await screen.findByRole('checkbox', { name: 'Done' }))
  expect(changed).toHaveBeenLastCalledWith(true)
})

test('a number column is a number box; emptying it gives no value', async () => {
  const changed = vi.fn()
  draw(<Held column="hours" start="2.5" changed={changed} />)
  const box = await screen.findByRole('spinbutton', { name: 'Hours' })
  expect(box).toHaveValue(2.5)
  fireEvent.change(box, { target: { value: '' } })
  expect(changed).toHaveBeenLastCalledWith(null)
})

test('a Long Text column is a box of several lines', async () => {
  draw(<Held column="notes" start="Check the hinge" />)
  const box = await screen.findByRole('textbox', { name: 'Notes' })
  expect(box.tagName).toBe('TEXTAREA')
  expect(box).toHaveValue('Check the hinge')
})

test('a read-only column is shown, not changeable', async () => {
  draw(<Held column="code" start="V-001" />)
  const box = await screen.findByRole('textbox', { name: 'Code' })
  expect(box).toHaveValue('V-001')
  expect(box).toBeDisabled()
})

test("a Reference column is the platform's picker for the Table it links to", async () => {
  draw(<Held column="site" />)
  const box = await screen.findByRole('combobox', { name: 'Site' })
  fireEvent.focus(box)
  expect(await screen.findByText('North Yard')).toBeInTheDocument()
})

test("a Reference to a person is the platform's person picker", async () => {
  const { reads } = draw(<Held column="lead" />)
  const box = await screen.findByRole('combobox', { name: 'Lead' })
  fireEvent.focus(box)
  fireEvent.change(box, { target: { value: 'Asha' } })
  expect(await screen.findByText('Asha Rao')).toBeInTheDocument()
  expect(reads.some((path) => path.startsWith('/api/people/pick?q=Asha'))).toBe(true)
})

test("an attachment is uploaded with the person's own rights, privately, for the row it belongs to, and shown as a link to the file", async () => {
  const changed = vi.fn()
  const { uploads } = draw(<Held column="photo" row="VIS-1" changed={changed} />)
  const picker = await waitFor(() => { const input = document.querySelector<HTMLInputElement>('input[type=file]'); expect(input).toBeTruthy(); return input! })
  const file = new File(['png'], 'gate.png', { type: 'image/png' })
  fireEvent.change(picker, { target: { files: [file] } })
  await waitFor(() => expect(changed).toHaveBeenLastCalledWith('/private/files/0123456789abcdef_gate.png'))
  expect(uploads).toEqual([{ file, table: 'visits.visit', row: 'VIS-1', column: 'photo', private: true }])
  expect(await screen.findByRole('link', { name: 'gate.png' })).toHaveAttribute('href', '/private/files/0123456789abcdef_gate.png')
})

test('an attachment can be cleared', async () => {
  const changed = vi.fn()
  draw(<Held column="photo" start="/private/files/0123456789abcdef_gate.png" changed={changed} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Clear Photo' }))
  expect(changed).toHaveBeenLastCalledWith(null)
})

test('a column the Table does not have draws nothing', async () => {
  draw(<><Held column="nonesuch" /><Held column="title" /></>)
  await screen.findByRole('textbox', { name: /Title/ })
  expect(screen.getAllByRole('textbox')).toHaveLength(1)
})

test('a column this person may not read draws nothing, so nothing is typed that the server would drop', async () => {
  draw(<><Held column="cost_price" /><Held column="title" /></>)
  await screen.findByRole('textbox', { name: /Title/ })
  expect(screen.queryByText('Cost price')).not.toBeInTheDocument()
  expect(screen.queryByRole('spinbutton')).not.toBeInTheDocument()
})

test("a date shows under its box as the instance's settings write it, as in the Admin", async () => {
  draw(<Held column="visit_date" start="2026-12-24" />)
  expect(await screen.findByTestId('preview-visit_date')).toHaveTextContent('24-Dec-2026')
})

test("an amount shows under its box in the instance's currency and precision", async () => {
  draw(<Held column="fee" start="1234.5" />)
  expect(await screen.findByTestId('preview-fee')).toHaveTextContent(fmtCurrency(1234.5, 2, 'USD'))
})

test('a read-only date shows only the value as the settings write it, once', async () => {
  draw(<Held column="checked_on" start="2026-12-20" />)
  const box = await screen.findByRole('textbox', { name: 'Checked on' })
  await waitFor(() => expect(box).toHaveValue('20-Dec-2026'))
  expect(screen.queryByTestId('preview-checked_on')).not.toBeInTheDocument()
})

test('a linked row picked in the field is the column\'s value', async () => {
  const changed = vi.fn()
  draw(<Held column="site" changed={changed} />)
  fireEvent.focus(await screen.findByRole('combobox', { name: /Site/ }))
  fireEvent.mouseDown(await screen.findByTestId('link-option'))
  await waitFor(() => expect(changed).toHaveBeenCalledWith('S-1'))
})

test('a link to a row of any Table has no box to pick in until its Table is chosen', () => {
  draw(<ColumnControl table="visits.visit" column={{ column_name: 'about', column_type: 'Reference', table_column: 'about_table' }} value={null} onChange={() => {}} />)
  expect(screen.getByPlaceholderText('Choose its Table first')).toBeDisabled()
})
