import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, type PlatformCalls } from './platform'
import { LinkedRecords } from './LinkedRecords'
import { RecordPagesProvider } from './RecordLink'

const column = (column_name: string, label: string, column_type = 'Data', extra = {}) => ({ column_name, label, column_type, reference_table: null, choices: null, hidden: false, in_list_view: false, ...extra })
const table = (name: string, label: string, title_column: string, columns: unknown[]) => ({ name, label, title_column, id_pattern: 'hash', sort_column: 'updated_at', sort_order: 'desc', columns })
const TABLES: Record<string, unknown> = {
  Site: table('Site', 'Site', 'site_name', [column('site_name', 'Site name'), column('region', 'Region', 'Reference', { reference_table: 'Region' })]),
  Region: table('Region', 'Region', 'region_name', [column('region_name', 'Region name')]),
  Visit: table('Visit', 'Visit', 'title', [column('title', 'Title'), column('visit_date', 'Date', 'Date'), column('done', 'Done', 'Check'), column('site', 'Site', 'Reference', { reference_table: 'Site' })]),
  Delivery: table('Delivery', 'Delivery', 'title', [column('title', 'Title'), column('site', 'Site', 'Reference', { reference_table: 'Site' })]),
}

/** A made-up platform holding one site with `visits` visits and no deliveries. */
function madeUp(visits: number): PlatformCalls {
  const rows = Array.from({ length: visits }, (_, i) => ({ row_id: `V-${i + 1}`, title: `Visit number ${i + 1}`, visit_date: `2026-12-${String(i + 1).padStart(2, '0')}`, done: i % 2 === 0, site: 'BAY' }))
  const connection = (name: string, count: number) => ({ table: name, column: 'site', via: null, count, filters: [['site', '=', 'BAY']] })
  const answer = (path: string) => {
    const url = new URL(path, 'http://made.up')
    const [, name, id] = /^\/api\/table\/([^/:]+)(?:\/([^:]+))?/.exec(url.pathname) ?? []
    if (url.pathname.endsWith(':connections')) return { connections: [connection('Delivery', 0), connection('Visit', visits)] }
    if (url.pathname.endsWith(':meta')) return TABLES[name!]
    if (id) return { row_id: 'BAY', site_name: 'Bayside', region: 'S' }
    if (name) return { data: rows.slice(0, Number(url.searchParams.get('limit_page_length'))), total: visits }
    return { date_format: 'dd-mon-yyyy', currency: 'INR', currency_precision: 2, float_precision: 2 }
  }
  return {
    get: async <T,>(path: string) => answer(path) as T,
    post: async <T,>() => ({ titles: [{ table: 'Region', row_id: 'S', title: 'South' }] }) as T,
    patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T,
    download: async () => { throw new Error('Nothing to download') },
  }
}
function OnAPage({ visits = 3 }: { visits?: number }) {
  const [calls] = useState(() => madeUp(visits))
  return <PlatformProvider calls={calls}><RecordPagesProvider pageFor={(t, id) => `#${t}/${id}`}>
    <div className="max-w-md"><LinkedRecords table="Site" row="BAY" /></div>
  </RecordPagesProvider></PlatformProvider>
}

/** LinkedRecords: what one record points to and what points to it, on any app's page. Name the Table and the record. */
const meta = {
  title: 'Shop floor/LinkedRecords',
  component: LinkedRecords,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  render: () => <OnAPage />,
} satisfies Meta<typeof LinkedRecords>
export default meta
// Each story draws it on a page with a made-up platform.
type Story = StoryObj

export const AFewVisits: Story = {}
export const NothingLinked: Story = { render: () => <OnAPage visits={0} /> }
/** The rest of a long group opens in place. */
export const ManyVisits: Story = {
  render: () => <OnAPage visits={14} />,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement)
    await userEvent.click(await page.findByRole('button', { name: 'Show all 14' }))
    await expect(await page.findByRole('link', { name: 'Visit number 14' })).toBeVisible()
  },
}
