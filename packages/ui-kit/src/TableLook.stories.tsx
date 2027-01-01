import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, waitFor, within } from 'storybook/test'
import type { ReactNode } from 'react'
import { Chip, tagClasses } from './Chip'
import { DataList } from './DataList'
import { Grid } from './Grid'
import { Indicator } from './Indicator'
import { PlatformProvider, type PlatformCalls } from './platform'
import { RecordList } from './record-list/RecordList'
import { StatusPill } from './StatusPill'
import { TableList } from './TableList'
import { ToastProvider } from './Toast'

interface Shelf { row_id: string; what: string; value: ReactNode }
const SHELVES: Shelf[] = [
  { row_id: '1', what: 'words', value: 'Kochi' },
  { row_id: '2', what: 'chip', value: <Chip hue="teal">Coastal</Chip> },
  { row_id: '3', what: 'status', value: <Indicator value="Open" label="Open" /> },
  { row_id: '4', what: 'pill', value: <StatusPill tone="positive">Answered</StatusPill> },
  { row_id: '5', what: 'tag', value: <span className={tagClasses()}>Email</span> },
]
const valueOf = (id: unknown) => SHELVES.find((s) => s.row_id === String(id))!.value

/** A made-up platform with one Table of the five shelves. Made once: the kit keeps one store per client. */
const calls: PlatformCalls = {
  get: async <T,>(path: string) => (path.includes(':meta') ? { name: 'shelf', label: 'Shelf', title_column: 'what', columns: [{ column_name: 'what', label: 'What', column_type: 'Data', in_list_view: true }] }
    : path.includes('/api/table/shelf?') ? { data: SHELVES.map(({ row_id, what }) => ({ row_id, what })), total: SHELVES.length }
    : path.includes('user_settings') ? { settings: null } : path.includes('view_default') ? { default: null } : {}) as T,
  post: async <T,>() => ({ titles: [] }) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T,
  upload: async <T,>() => ({}) as T, download: async () => ({ blob: new Blob(), name: null }),
}

/** The look every table shares: a grey header band, and rows told apart by space. */
const meta = { title: 'Shop floor/TableLook', parameters: { layout: 'padded' } } satisfies Meta
export default meta

const NONE = { title: 'None', body: 'None' }
export const ChipsKeepEveryRowLevel: StoryObj = {
  name: 'A chip, a pill or a tag adds nothing to its row, in every table',
  render: () => (
    <ToastProvider><PlatformProvider calls={calls}>
      <div className="flex flex-col gap-4">
        <div data-testid="DataList"><DataList caption="Shelves" rows={SHELVES} rowKey={(s) => s.row_id} empty={NONE}
          columns={[{ key: 'what', header: 'What', cell: (s) => s.what }, { key: 'value', header: 'Value', cell: (s) => s.value }]} /></div>
        {/* The Grid draws its own values, each a pill. */}
        <div data-testid="Grid"><Grid label="Shelves" rows={SHELVES.map((s) => ({ id: s.row_id, title: s.what }))} columns={[{ id: 'a', label: 'A', header: 'A' }]}
          steps={[{ value: 'own', label: 'Own' }]} saved={() => 'own'} waiting={new Map()} onStep={() => undefined} tooltip={() => ''} /></div>
        <div data-testid="RecordList"><RecordList<Shelf> name="shelves" label="Shelves" rows={SHELVES} nameOf={(s) => s.what} record={false}
          columns={[{ name: 'what', label: 'What', cell: (s) => s.what }, { name: 'value', label: 'Value', cell: (s) => s.value }]}
          groupings={[{ name: 'none', label: 'None', groups: (rows) => [{ key: 'all', title: '', rows }] }]} search={(s) => [s.what]} card={(s) => s.what} empty={NONE} /></div>
        <div data-testid="TableList"><TableList table="shelf" plain extraColumns={[{ label: 'Value', value: (row) => valueOf(row.row_id) }]} /></div>
      </div>
    </PlatformProvider></ToastProvider>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    const heights = () => Object.fromEntries(['DataList', 'Grid', 'RecordList', 'TableList'].map((name) => [name,
      [...canvas.getByTestId(name).querySelectorAll('tbody tr')].map((r) => r.getBoundingClientRect().height)]))
    await waitFor(() => expect(heights().TableList).toHaveLength(5))
    const level = (height: number) => SHELVES.map(() => height)
    await expect(heights()).toEqual({ DataList: level(44), Grid: level(44), RecordList: level(38), TableList: level(44) })
  },
}
