// Numbers and charts, the UI kit's parts on their own (#1664), with a stand-in for the page's calls.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, expect, test, vi } from 'vitest'
import { CHARTS_TOPIC, Chart, Dashboard, NumberCard, PlatformProvider, PlatformRefusal, usePlatformChange, type PlatformCalls } from '@featherbase/ui-kit'

afterEach(cleanup)

function show(parts: ReactNode, answer: (path: string) => unknown) {
  const get = vi.fn(async (path: string) => answer(path))
  render(<PlatformProvider calls={{ get } as unknown as PlatformCalls}>{parts}</PlatformProvider>)
  return get
}
const bars = (...values: number[]) => ({ data: values.map((value, i) => ({ label: `b${i}`, value })) })
const dropped = () => { throw new TypeError('Failed to fetch') }

test("rows counted are counts; a report's own values are shown as stored, never rounded", async () => {
  show(<><Chart label="Counted" table="T" group_by="g" /><Chart label="Grouped" report="R" group_by="g" /><Chart label="Values" report="R" value_field="amount" /></>,
    (path) => (path.includes('amount') ? bars(1234567.5, 1.2345) : bars(1234)))
  await waitFor(() => expect(screen.getByTestId('chart-Counted')).toHaveTextContent('1,234'))
  expect(screen.getByTestId('chart-Grouped')).toHaveTextContent('1,234')
  expect(screen.getByTestId('chart-Values')).toHaveTextContent('12,34,567.5')
  expect(screen.getByTestId('chart-Values')).toHaveTextContent('1.2345')
})

test('nothing to show, not allowed and not answered each say so, and the last can be tried again', async () => {
  let down = true
  show(<><Chart label="Empty" table="Empty" group_by="g" /><Chart label="Closed" table="Closed" group_by="g" /><NumberCard label="Down" table="Down" /></>, (path) => {
    if (path.includes('Empty')) return bars()
    if (path.includes('Closed')) throw new PlatformRefusal("You don't have read permission on Closed", 403, 'PermissionError')
    return down ? dropped() : { count: 7 }
  })
  await waitFor(() => expect(screen.getByTestId('chart-Empty')).toHaveTextContent('Nothing to show yet.'))
  expect(screen.getByTestId('chart-Closed')).toHaveTextContent('You can’t see this chart.')
  expect(await screen.findByRole('alert')).toHaveTextContent('This number couldn’t be read.')
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.getByTestId('card-value-Down')).toHaveTextContent('7'))
})

test("another refusal is told in the platform's own words", async () => {
  show(<Chart label="Gone" report="Old" />, () => { throw new PlatformRefusal('Report Old not found', 404, 'NotFoundError') })
  expect(await screen.findByRole('alert')).toHaveTextContent('Report Old not found')
})

test('after a page changes a row, its numbers are read again; a dropped read leaves the last ones, a refusal does not', async () => {
  let answer: () => unknown = () => ({ count: 1 })
  function Save() { const changed = usePlatformChange(); return <button onClick={() => void changed(CHARTS_TOPIC)}>Save</button> }
  show(<><NumberCard label="Open" table="T" /><Save /></>, () => answer())
  const value = screen.getByTestId('card-value-Open')
  const save = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Save' })) })
  await waitFor(() => expect(value).toHaveTextContent('1'))
  answer = () => ({ count: 2 }); await save()
  expect(value).toHaveTextContent('2')
  answer = dropped; await save()
  expect(value).toHaveTextContent('2')
  answer = () => { throw new PlatformRefusal('No', 403, 'PermissionError') }; await save()
  expect(value).toHaveTextContent('—')
})

test('a dashboard with nothing in it says so, also when its settings cannot be read as settings', async () => {
  show(<Dashboard name="Bare" />, () => ({ row_id: 'Bare', config: '{' }))
  await waitFor(() => expect(screen.getByTestId('dashboard')).toHaveTextContent('BareThis dashboard has no numbers or charts yet.'))
})

test.for([
  [404, 'This dashboard isn’t here'], [403, 'You can’t open this dashboard'], [500, 'This dashboard couldn’t be opened'],
] as const)("a dashboard that can't be opened says why on a package's page: %i", async ([status, words]) => {
  show(<Dashboard name="Floor" />, () => { throw new PlatformRefusal('No', status) })
  expect(await screen.findByTestId('dashboard-error')).toHaveTextContent(words)
})
