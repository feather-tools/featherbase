import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, type PlatformCalls } from './platform'
import { RecordRetirement } from './Retirement'

const PERSON = 'psn_madeupmadeupmadeupaa'

/** A made-up platform holding one task. */
function madeUp(retired: boolean, may: boolean): PlatformCalls {
  let row: Record<string, unknown> = retired ? { retired_at: '2026-12-20T09:30:00Z', retired_by: PERSON, retired_reason: 'Entered twice' } : { retired_at: null }
  const answer = (path: string) => path.endsWith(':capabilities') ? { keeps: true, retire: may && !row.retired_at, reactivate: may && !!row.retired_at }
    : row
  return {
    get: async <T,>(path: string) => answer(path) as T,
    post: async <T,>(path: string, body?: unknown) => {
      if (path.endsWith(':retire')) row = { retired_at: '2026-12-22T10:00:00Z', retired_by: PERSON, retired_reason: (body as { reason: string }).reason }
      if (path.endsWith(':reactivate')) row = { retired_at: null }
      return (path === '/api/row_people' ? { 'T-1': { retired_by: { id: PERSON, name: 'Arun Prakash', can_open: true } } } : {}) as T
    },
    patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => { row = { retired_at: '2026-12-22T10:00:00Z', retired_by: PERSON, retired_reason: null }; return {} as T }, upload: async <T,>() => ({}) as T,
    download: async () => { throw new Error('Nothing to download') },
  }
}
function OnAPage({ retired = false, may = true }: { retired?: boolean; may?: boolean }) {
  const [calls] = useState(() => madeUp(retired, may))
  return <PlatformProvider calls={calls}><RecordRetirement table="Task" row="T-1" name="Count the shelf" /></PlatformProvider>
}

/** RecordRetirement: one record deleted, which keeps it, and restored, on any app's page. */
const meta = {
  title: 'Shop floor/RecordRetirement',
  component: OnAPage,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
} satisfies Meta<typeof OnAPage>
export default meta
type Story = StoryObj<typeof meta>

export const InUse: Story = {}
export const Retired: Story = { args: { retired: true } }
export const RetiredForAReader: Story = { args: { retired: true, may: false } }
export const RetireAndBringBack: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    // Nothing is asked: it is deleted at once, and says by whom.
    await userEvent.click(await canvas.findByTestId('record-retire'))
    await expect(await canvas.findByTestId('retired-badge')).toHaveTextContent('Deleted')
    await userEvent.click(await canvas.findByTestId('record-reactivate'))
    await expect(await canvas.findByTestId('record-retire')).toBeVisible()
  },
}
