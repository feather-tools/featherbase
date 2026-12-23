// #1654: the kit's Comments on a page, with the page's calls answered here.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { Comments, PlatformProvider, type PlatformCalls } from '@featherbase/ui-kit'

const DEV = 'psn_dev'
function page() {
  let versions: unknown[] = []
  const get = vi.fn(async (path: string) => {
    if (path.startsWith('/api/activity/')) return { created: { created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T09:00:00Z' }, comments: [], versions, follow: 'Muted',
      people: { [DEV]: { can_open: false }, psn_a: { can_open: false, name: 'Someone' }, psn_b: { can_open: true, name: 'Ravi Nair' } } }
    if (path.endsWith(':capabilities')) return { comment: true }
    return { enable_discussion: true, columns: [{ column_name: 'with', label: 'With', column_type: 'Data' }] }
  })
  const calls = { get } as unknown as PlatformCalls
  const at = (row: string, changedAt: string) => <PlatformProvider calls={calls}><Comments table="Order" row={row} changedAt={changedAt} /></PlatformProvider>
  return { at, edit: () => { versions = [{ created_by: DEV, author_name: 'Dev', created_at: '2026-12-22T10:00:00Z', data: { changed: [['with', 'psn_a', 'psn_b']] } }] } }
}

test('a change made elsewhere on the page shows at once, naming only the people the reader may open', async () => {
  const { at, edit } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByTestId('activity-created')
  expect(screen.queryByTestId('activity-version')).toBeNull()
  edit()
  rerender(at('A', '2'))
  expect(await screen.findByTestId('activity-diff')).toHaveTextContent('changed With from Someone to Ravi Nair')
  expect(within(screen.getByTestId('activity-diff')).getAllByRole('link')).toHaveLength(1)
})

test('a draft stays with its record when the page moves to another', async () => {
  const { at } = page()
  const { rerender } = render(at('A', '1'))
  await screen.findByTestId('comment-input')
  rerender(at('B', '1'))
  await screen.findByTestId('comment-input')
  rerender(at('A', '1'))
  await userEvent.type(await screen.findByTestId('comment-input'), 'For A')
  rerender(at('B', '1'))
  await waitFor(() => expect(screen.getByTestId('comment-input')).toHaveValue(''))
})
