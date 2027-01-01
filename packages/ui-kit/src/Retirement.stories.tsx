import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, type PlatformCalls } from './platform'
import { RecordRetirement } from './Retirement'

const PERSON = 'psn_madeupmadeupmadeupaa'

/** A made-up platform holding one task. */
function madeUp(retired: boolean, may: boolean): PlatformCalls {
  let row: Record<string, unknown> = retired ? { retired_at: '2026-12-20T09:30:00Z', retired_by: PERSON, retired_reason: 'Entered twice' } : { retired_at: null }
  const answer = (path: string) => path.endsWith(':capabilities') ? { retire: may && !row.retired_at, reactivate: may && !!row.retired_at }
    : row
  return {
    get: async <T,>(path: string) => answer(path) as T,
    post: async <T,>(path: string, body?: unknown) => {
      if (path.endsWith(':retire')) row = { retired_at: '2026-12-22T10:00:00Z', retired_by: PERSON, retired_reason: (body as { reason: string }).reason }
      if (path.endsWith(':reactivate')) row = { retired_at: null }
      return (path === '/api/row_people' ? { 'T-1': { retired_by: { id: PERSON, name: 'Arun Prakash', can_open: true } } } : {}) as T
    },
    patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T, delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T,
    download: async () => { throw new Error('Nothing to download') },
  }
}
function OnAPage({ retired = false, may = true }: { retired?: boolean; may?: boolean }) {
  const [calls] = useState(() => madeUp(retired, may))
  return <PlatformProvider calls={calls}><RecordRetirement table="Task" row="T-1" name="Count the shelf" kind="Task" /></PlatformProvider>
}

/** RecordRetirement: one record taken out of use with a reason, and put back, on any app's page. */
const meta = {
  title: 'Shop floor/RecordRetirement',
  component: RecordRetirement,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  render: () => <OnAPage />,
} satisfies Meta<typeof RecordRetirement>
export default meta
// Each story draws it on a page with a made-up platform.
type Story = StoryObj

export const InUse: Story = {}
export const Retired: Story = { render: () => <OnAPage retired /> }
export const RetiredForAReader: Story = { render: () => <OnAPage retired may={false} /> }
export const RetireAndBringBack: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByTestId('record-retire'))
    await userEvent.type(await canvas.findByLabelText('Reason'), 'Out of season')
    await userEvent.click(canvas.getByTestId('retire-row-confirm'))
    await expect(await canvas.findByTestId('retired-reason')).toHaveTextContent('Out of season')
    await userEvent.click(await canvas.findByTestId('record-reactivate'))
    await expect(await canvas.findByTestId('record-retire')).toBeVisible()
  },
}
