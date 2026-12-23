// #1410: a page in the sidebar's Recently Opened is named by its title, which
// arrives after the row is first drawn. The row must survive its arrival: it
// once took the whole screen down with it.
import { screen, waitFor } from '@testing-library/react'
import { pageHref } from 'shared'
import { vi } from 'vitest'
import { api } from '../src/lib/api'
import { recordAction } from '../src/lib/recents'
import { test, expect, renderApp } from './pg-test'

test('a page opened before is listed by its title, which comes after the list is drawn', async ({ admin }) => {
  await admin.post('/api/table/Page', { row_id: 'reorder-plan', title: 'Reorder Plan', module: 'Reorder', source: 'export default function Page() {\n  return <p>Plan</p>\n}\n' })
  recordAction('Administrator', { kind: 'page', key: `page:${pageHref('reorder-plan')}`, label: 'reorder-plan', path: pageHref('reorder-plan') }, Date.now() - 60_000)
  let giveTitles = () => {}
  const late = new Promise<void>((resolve) => { giveTitles = resolve })
  const get = api.get
  vi.spyOn(api, 'get').mockImplementation(async (path: string) => {
    if (path === '/api/home_pages') await late
    return get(path)
  })
  await renderApp('/featherbase/admin/all-tables', admin)
  await waitFor(() => expect(screen.getAllByTestId('sidebar-recent').map((link) => link.textContent).join('|')).toContain('reorder-plan'))
  giveTitles()
  await waitFor(() => expect(screen.getAllByTestId('sidebar-recent').map((link) => link.textContent).join('|')).toContain('Reorder Plan'))
  expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument()
})
