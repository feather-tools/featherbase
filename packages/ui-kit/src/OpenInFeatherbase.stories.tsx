import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, within } from 'storybook/test'
import { OpenInFeatherbase } from './OpenInFeatherbase'
import { PlatformProvider, type PlatformCalls } from './platform'

const madeUp = (admin: boolean): PlatformCalls => ({
  get: async <T,>() => ({ capabilities: { admin } }) as T,
  post: async <T,>() => ({}) as T, patch: async <T,>() => ({}) as T, put: async <T,>() => ({}) as T,
  delete: async <T,>() => ({}) as T, upload: async <T,>() => ({}) as T,
  download: async () => { throw new Error('Nothing to download') },
})
function OnAPage({ admin }: { admin: boolean }) {
  const [calls] = useState(() => madeUp(admin))
  return <PlatformProvider calls={calls}><p className="flex items-center gap-3 text-ink">Paint the hall <OpenInFeatherbase table="planner.job" row="JOB-1" /></p></PlatformProvider>
}

/** OpenInFeatherbase: from an app's own page of a record to the Admin's page of it. */
const meta = {
  title: 'Shop floor/OpenInFeatherbase',
  component: OpenInFeatherbase,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  render: () => <OnAPage admin />,
} satisfies Meta<typeof OpenInFeatherbase>
export default meta
// Each story draws it on a page with a made-up platform.
type Story = StoryObj

export const CanUseTheAdmin: Story = {
  play: async ({ canvasElement }) => {
    await expect(await within(canvasElement).findByRole('link', { name: 'Open in Featherbase' })).toHaveAttribute('href', '/featherbase/admin/table/planner.job/row/JOB-1?in_admin=1')
  },
}

export const CannotUseTheAdmin: Story = { render: () => <OnAPage admin={false} /> }
