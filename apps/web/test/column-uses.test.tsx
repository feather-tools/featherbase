// #2010: how the uses of a column are drawn, from an answer alone: what a rename leaves behind comes first, what the
// viewer has no page for is plain words, and what they may not see is said without being named. What is listed, and for
// whom, is the server's (apps/server/test/column-uses.test.ts).
import { render, screen, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, test, vi } from 'vitest'
import type { ColumnUse, ColumnUses as Answer } from 'server/src/column-uses'
import { ColumnUses } from '../src/components/ColumnUses'
import { api } from '../src/lib/api'

afterEach(() => { vi.restoreAllMocks() })

const use = (name: string, after_rename: ColumnUse['after_rename'], more: Partial<ColumnUse> = {}): ColumnUse => ({
  kind: 'Email rule', name, how: 'sends by its value', after_rename, record: { table: 'Email Rule', row_id: name }, href: `/rule/${name}`, ...more,
})
function show(answer: Partial<Answer>, props: { asking?: 'removal' } = {}) {
  vi.spyOn(api, 'get').mockResolvedValue({ table: 'Customer', column: 'city', rows: 1, uses: [], more: false, not_known: 'Code is not listed.', ...answer })
  render(
    <QueryClientProvider client={new QueryClient()}><ColumnUses table="Customer" column="city" {...props} /></QueryClientProvider>,
  )
}

test('what a rename leaves behind comes before what follows it, and what stops it comes first', async () => {
  show({ uses: [use('Follows', 'follows'), use('Stays', 'keeps', { off: true }), use('Stops', 'refused')] })
  const groups = await screen.findAllByTestId('column-uses-group')
  expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Stops a Rename', 'Keeps the Old Name', 'Follows a Rename'])
  expect(groups.map((group) => group.textContent!.includes('Change these by hand.'))).toEqual([false, true, false])
  expect(within(groups[1]!).getByRole('link', { name: 'Stays' })).toHaveAttribute('href', '/rule/Stays')
  expect(groups[1]).toHaveTextContent('Email rule: sends by its value')
  expect(groups[1]).toHaveTextContent('Off')
  expect(groups[0]).not.toHaveTextContent('Off')
})

test('asking about a removal, what the server would refuse it for comes first, whatever a rename would do', async () => {
  show({ uses: [use('Follows', 'follows'), use('Outside', 'refused'), use('Needs it', 'follows', { stops_removal: true })] }, { asking: 'removal' })
  const groups = await screen.findAllByTestId('column-uses-group')
  expect(groups.map((group) => group.getAttribute('aria-label'))).toEqual(['Stops the Removal', 'Also Used By'])
  expect(within(groups[0]!).getAllByRole('link').map((link) => link.textContent)).toEqual(['Needs it'])
  expect(groups[1]).not.toHaveTextContent('Change these by hand.')
})

test('asking about a removal nothing stops, they are one list', async () => {
  show({ uses: [use('Follows', 'follows'), use('Stays', 'keeps')] }, { asking: 'removal' })
  expect((await screen.findAllByTestId('column-uses-group')).map((group) => group.getAttribute('aria-label'))).toEqual(['Used By'])
})

test('a use with no page for this person is plain words, and one that is no record still opens', async () => {
  show({ uses: [use('You', 'keeps', { kind: 'List choices', record: null, href: null }), use('An App', 'keeps', { kind: 'App', record: null, href: '/apps' })] })
  expect(await screen.findByText('You')).toBeVisible()
  expect(screen.queryByRole('link', { name: 'You' })).toBeNull()
  expect(screen.getByRole('link', { name: 'An App' })).toHaveAttribute('href', '/apps')
})

test('more that this person may not see is said, and then nothing claims the column is unused', async () => {
  show({ more: true, rows: null })
  expect(await screen.findByTestId('column-uses-more')).toHaveTextContent('Something you may not see also uses it.')
  expect(screen.getByTestId('column-uses')).not.toHaveTextContent('Nothing found')
  expect(screen.queryByTestId('column-uses-rows')).toBeNull()
  expect(screen.getByTestId('column-uses')).toHaveTextContent('Code is not listed.')
})

test('an answer that did not come is said, never shown as unused', async () => {
  vi.spyOn(api, 'get').mockRejectedValue(new Error('down'))
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ColumnUses table="Customer" column="city" /></QueryClientProvider>,
  )
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not find what uses this column.')
})
