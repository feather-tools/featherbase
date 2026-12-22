import type { Meta, StoryObj } from '@storybook/react-vite'
import type { RecordShares } from 'shared'
import { expect, userEvent, within } from 'storybook/test'
import { PlatformProvider, type PlatformCalls } from './platform'
import { ShareButton, SharedWithYou } from './Share'

const at = '2026-12-22T09:30:00.000Z'
const PEOPLE = [{ row_id: 'E-1', label: 'Suresh Babu · E-1' }, { row_id: 'E-2', label: 'Suresh Iyer · E-2' }]
const start: RecordShares = {
  may_give: 'edit', table_label: 'Vendor Agreements', today: '2026-12-22', mine: null, shares: [],
  already: [{ person: 'E-9', name: 'Lakshmi Varadan', why: 'made it' }],
}

/** Answers as the platform would, from this story's own made-up record. */
function platform(first: RecordShares): PlatformCalls {
  let now = first
  const answer = <T,>(value: unknown) => Promise.resolve(value as T)
  return {
    get: (path) => answer(path.startsWith('/api/people/pick') ? { people: PEOPLE } : now),
    post: (_path, body) => {
      const asked = body as { person: string; may: 'view' | 'edit'; ends_on: string | null }
      now = { ...now, shares: [...now.shares, { id: asked.person, person: asked.person, name: PEOPLE.find((p) => p.row_id === asked.person)!.label.split(' · ')[0]!,
        may: asked.may, ends_on: asked.ends_on, shared_by: 'E-9', shared_by_name: 'Lakshmi Varadan', shared_at: at, may_change: true }] }
      return answer({ id: asked.person })
    },
    patch: () => answer({ ok: true }), put: () => answer(null), upload: () => answer(null), download: () => answer(null),
    delete: (path) => { now = { ...now, shares: now.shares.filter((s) => !path.endsWith(s.id)) }; return answer({ ok: true }) },
  }
}

/** ShareButton: share one record with one person, see who has it, and take it back. SharedWithYou tells that person. */
const meta = {
  title: 'Shop floor/ShareButton',
  component: ShareButton,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { table: 'Vendor Agreement', row: 'VA-0032' },
} satisfies Meta<typeof ShareButton>
export default meta
type Story = StoryObj<typeof meta>

const on = (first: RecordShares): Story['render'] => (args) => (
  <PlatformProvider calls={platform(first)}><div className="flex min-h-96 justify-end"><ShareButton {...args} /></div></PlatformProvider>
)

export const ShareWithAPerson: Story = {
  render: on(start),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(await canvas.findByRole('button', { name: 'Share' }))
    await userEvent.type(canvas.getByLabelText('Person'), 'suresh')
    await userEvent.click(await canvas.findByRole('button', { name: /Suresh Babu/ }))
    await userEvent.click(canvas.getByTestId('share-give'))
    await expect(await canvas.findByText(/Shared with Suresh Babu/)).toBeVisible()
    await expect(canvas.getByTestId('share-button')).toHaveTextContent('Share · 1')
  },
}
export const PartOfItIsHidden: Story = {
  render: on({ ...start, may_give: null, already: [], why: 'Part of this record is hidden from you, and a person it is shared with would see all of it. So you can’t share it.' }),
}
export const ToldToThePerson: Story = {
  render: (args) => (
    <PlatformProvider calls={platform({ ...start, may_give: null, already: [], mine: { may: 'view', ends_on: '2026-12-31', shared_by: 'E-9', shared_by_name: 'Lakshmi Varadan', shared_at: at } })}>
      <SharedWithYou table={args.table} row={args.row} />
    </PlatformProvider>
  ),
}
