import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, type PlatformCalls } from '../platform'
import { TableImport } from './TableImport'

/** A made-up platform with one answer about what may be imported, and a check that finds one row to refuse. Made once
 *  per story: the kit keeps one store per client. */
const platform = (options: object, runs: object[] = []): PlatformCalls => ({
  get: async <T,>(path: string) => (path.includes(':import-runs') ? { runs, more: false } : path.includes(':import-run?') ? { run: runs[0], rows: [], more_rows: 0, reasons: '#1: Quantity must be a whole number' } : options) as T,
  post: async <T,>(_path: string, body?: unknown) => ((body as { analyze_keys?: boolean }).analyze_keys
    ? { key_candidates: [{ column: 'item_name', matched: 2, complete: true, can_match: true }] }
    : { valid: 1, updated: 1, inserted: 0, changed: 1, unchanged: 0, tracks_changes: true, fields_updated: 1, failed: [{ index: 1, message: 'Quantity must be a whole number' }] }) as T,
  patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T,
  download: async () => ({ blob: new Blob(), name: null }),
})
const open = platform({
  label: 'Item', may_add: true, may_change: true, reason: null, last_match: null, match_on: ['row_id', 'item_name', 'quantity'],
  columns: [{ column_name: 'item_name', label: 'Item name', column_type: 'Data' }, { column_name: 'quantity', label: 'Quantity', column_type: 'Int' }],
})
const closed = platform({ label: 'Item', may_add: false, may_change: false, reason: 'You may look at these rows, but not add or change them.', columns: [], match_on: [], last_match: null })

const past = { run_id: 'one', file_name: 'stock.csv', sheets: ['Stock'], at: '2026-12-23T08:30:00Z', by: 'x', mine: true, updated: 2, inserted: 1, failed: 1, added_there: 1, others: false, reverted_at: null, undo_refusal: null }
const withPast = platform({ label: 'Item', may_add: false, may_change: false, reason: 'You may look at these rows, but not add or change them.', columns: [], match_on: [], last_match: null }, [
  past,
  { ...past, run_id: 'two', file_name: 'new items.csv', updated: 0, undo_refusal: 'Undoing this removes rows, and you may not delete rows here.' },
  { ...past, run_id: 'three', file_name: 'old.csv', reverted_at: '2026-12-22T08:30:00Z' },
])

/** TableImport: a spreadsheet into one Table, on any app's page. The page names the Table and nothing else. */
const meta = {
  title: 'Shop floor/TableImport',
  component: TableImport,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { table: 'pantry.item' },
} satisfies Meta<typeof TableImport>
export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = { render: (args) => <PlatformProvider calls={open}><TableImport {...args} /></PlatformProvider> }
export const MayOnlyLook: Story = { render: (args) => <PlatformProvider calls={closed}><TableImport {...args} /></PlatformProvider> }
export const PastImports: Story = {
  render: (args) => <PlatformProvider calls={withPast}><TableImport {...args} /></PlatformProvider>,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click((await page.findAllByRole('button', { name: 'Show its rows' }))[0])
    await expect(await page.findByText(/from the sheet Stock/)).toBeVisible()
  },
}
export const Checked: Story = {
  render: (args) => <PlatformProvider calls={open}><TableImport {...args} /></PlatformProvider>,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.upload(await page.findByLabelText('Spreadsheet to import'), new File(['Item name,Quantity\nRice,65\nSalt,many'], 'stock.csv', { type: 'text/csv' }))
    await userEvent.click(await page.findByRole('button', { name: 'Match on Item name' }))
    await userEvent.click(page.getByRole('button', { name: 'Check' }))
    await expect(await page.findByText(/1 row ready, 1 with problems/)).toBeVisible()
  },
}
