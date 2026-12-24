import type { Meta, StoryObj } from '@storybook/react-vite'
import { expect, within } from 'storybook/test'
import { rowHref } from 'shared'
import { PersonLabel } from './PersonLabel'
import { LinkedPerson } from './people'
import { PlatformProvider, type PlatformCalls } from './platform'

/**
 * **Every person is named so they can be told apart (#1345).** One component for every surface that names a
 * person: search, pickers, reference cells, record headers, Recently Opened and activity lines. The name is a
 * RecordLink to the Person; beside it, in muted text, `code · role at place`. No surface builds its own.
 *
 * - `stacked` puts the words on a second line (search, pickers, headers); they wrap on a phone.
 * - `inline` puts them after the name (reference cells, activity); a narrow space drops the role first, then
 *   the place, never the code.
 * - Several current codes: the main one, then a `+1 code` chip listing the others.
 * - No code: `role at place`. Nothing at all: the name alone, or in a list to choose from (`choosing`) the email. From outside: `Managing Director at Lakeside Fashions · Group Company`,
 *   each where known, or `External`. Former staff: `Former Staff · left … · code`.
 * - An app's page that holds only a person's id draws `PersonById`, which reads who they are, once for the whole page.
 * - Everyone signed in reads these words; the server works them out. The name is a link only to someone who may open the
 *   person, and an email, a `+1 code` chip and a leaving day come only to someone who may read them. Made-up people.
 * - **Acting (#1496)**: a tester acting as the person put them there: ` · by <tester> (acting)` after the name, the
 *   same words on every screen. Apps take it from `POST /api/row_people` with `RowPersonLabel`.
 */
const meta = {
  title: 'Shop floor/PersonLabel',
  component: PersonLabel,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
  args: { rowId: 'psn_madeupmadeupmadeupaa', name: 'Arun Prakash', label: { code: 'TN-10001', role: 'Store Manager', place: 'Lakeside', email: 'arun.prakash@example.test' } },
} satisfies Meta<typeof PersonLabel>
export default meta
type Story = StoryObj<typeof meta>

export const Stacked: Story = {
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await expect(c.getByRole('link')).toHaveAttribute('href', rowHref('Person', 'psn_madeupmadeupmadeupaa'))
    await expect(c.getByTestId('person-meta')).toHaveTextContent('TN-10001 · Store Manager at Lakeside')
  },
}

export const Inline: Story = { args: { layout: 'inline' } }

export const InANarrowCell: Story = {
  args: { layout: 'inline' },
  decorators: [(Story) => <div style={{ width: '13rem' }}><Story /></div>],
}

export const SeveralCodes: Story = {
  args: { label: { code: 'TN-10002', role: 'Cashier', place: 'Hill Road', more_codes: [{ code: 'TN-10001', table: 'Employee', row_id: 'TN-10001' }] } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('person-more-codes')).toHaveTextContent('+1 code')
  },
}

export const NoCode: Story = { args: { label: { role: 'Area Manager', place: 'North Cluster' } } }

export const OnlyAnEmail: Story = {
  args: { choosing: true, name: 'Visiting Auditor', label: { email: 'auditor@example.test' } },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('person-meta')).toHaveTextContent('auditor@example.test')
  },
}

export const FormerStaff: Story = { args: { label: { code: 'TN-10003', standing: 'left', left_on: '2026-08-31' } } }

export const Consultant: Story = { args: { name: 'Kavya Iyer', label: { standing: 'consultant', email: 'kavya.iyer@example.test' } } }

export const GroupCompany: Story = { args: { name: 'Farah Sheikh', label: { standing: 'group-company', role: 'Managing Director', place: 'Lakeside Fashions' } } }

export const External: Story = { args: { name: 'Nila Das', label: { standing: 'external', email: 'nila.das@example.test' } } }

export const TwoWhoReadTheSame: Story = {
  args: { withEmail: true },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByTestId('person-meta')).toHaveTextContent('arun.prakash@example.test')
  },
}

export const NotOpenToTheViewer: Story = {
  args: { canOpen: false },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('link')).toBeNull()
  },
}

export const Acting: Story = {
  args: { acting: { tester: { id: 'psn_madeupmadeupmadeupbb', name: 'Ravi Tester', can_open: true } } },
  play: async ({ canvasElement }) => {
    const c = within(canvasElement)
    await expect(c.getByTestId('acting-by')).toHaveTextContent('· by Ravi Tester (acting)')
    await expect(c.getByTestId('acting-by')).toHaveAttribute('title', 'Ravi Tester made this change while acting as Arun Prakash. It counts as theirs.')
  },
}

export const ActingInline: Story = { args: { ...Acting.args, layout: 'inline' } }

const LONG = 'Padmavathi Venkataraghavan · Regional Operations Director at Lakeside Fashions and Home Furnishings · Group Company'
const naming = (can_open: boolean) => ({
  post: async () => ({ people: { psn_madeupmadeupmadeupaa: { id: 'psn_madeupmadeupmadeupaa', name: 'Padmavathi Venkataraghavan', can_open,
    label: { standing: 'group-company', role: 'Regional Operations Director', place: 'Lakeside Fashions and Home Furnishings' } } } }),
}) as unknown as PlatformCalls

/** The line under a record's title: one line high beside the field's name, cut with an ellipsis where it is narrow, for
 *  whoever may open the person (a link) and whoever may not (plain). */
export const UnderARecordsTitle: Story = {
  render: () => <>
    {[true, false].map((may) => (
      <PlatformProvider key={String(may)} calls={naming(may)}>
        {[900, 330].map((width) => (
          <div key={width} style={{ width }} className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <span className="inline-flex min-w-0 items-center gap-2 text-sm"><span className="shrink-0 text-ink-muted">Lead</span><LinkedPerson rowId="psn_madeupmadeupmadeupaa" /></span>
          </div>
        ))}
      </PlatformProvider>
    ))}
  </>,
  play: async ({ canvasElement }) => {
    const lines = await within(canvasElement).findAllByTestId('linked-person')
    await expect(lines).toHaveLength(4)
    for (const line of lines) {
      await expect(line).toHaveTextContent(LONG)
      await expect(line).toHaveAttribute('title', LONG)
      await expect(line.getBoundingClientRect().height).toBeLessThan(30)
      await expect(line.getBoundingClientRect().width).toBeGreaterThan(200)
    }
    await expect(within(canvasElement).getAllByRole('link')).toHaveLength(2)
  },
}
