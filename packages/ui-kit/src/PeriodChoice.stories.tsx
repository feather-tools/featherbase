import type { Meta, StoryObj } from '@storybook/react-vite'
import { useState } from 'react'
import { expect, userEvent, within } from 'storybook/test'
import { PeriodChoice } from './PeriodChoice'
import { daysOf, type Period } from './periods'

function Page({ today }: { today: string }) {
  const [period, setPeriod] = useState<Period>('full'), days = daysOf(period, '2026-12', today)!
  return <div className="grid gap-3"><PeriodChoice month="2026-12" today={today} value={period} onChange={setPeriod} /><p data-testid="days">{days.from} to {days.to}</p></div>
}
const meta = { title: 'Shop floor/PeriodChoice', component: PeriodChoice, tags: ['autodocs'], parameters: { layout: 'padded' }, render: () => <Page today="2026-12-13" /> } satisfies Meta<typeof PeriodChoice>
export default meta
type Story = StoryObj

export const MonthUnderWay: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Month To Date' }))
    await expect(canvas.getByTestId('days')).toHaveTextContent('2026-12-01 to 2026-12-12')
  },
}
export const MonthThatIsOver: Story = {
  render: () => <Page today="2027-01-10" />,
  play: async ({ canvasElement }) => { await expect(within(canvasElement).getAllByRole('button').map((b) => b.textContent)).toEqual(['Full Month', 'Day By Day']) },
}
