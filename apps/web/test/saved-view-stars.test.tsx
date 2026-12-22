// #1229, Codex review rounds 3 and 4: the person's stars on shared views live
// in their navigation settings. A star may change only once those settings were
// actually read from the server: before that, or after a failed read, the
// stars are unknown, and saving would overwrite them. #1665: the UI kit's bar.
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import type { ListFilter } from 'shared'
import { PlatformProvider, PlatformRefusal, SavedViewsBar, type PlatformCalls } from '@featherbase/ui-kit'

const NAVIGATION = '/api/user_settings/__navigation'
const VIEW = { row_id: 'v2', label: 'Low Stock', filters: [['quantity', '<', 3]], shared: true, mine: false }

/** The bar over one view a colleague shared; `read` answers the person's settings, and every save is kept. */
function bar(read: () => Promise<unknown>) {
  const puts: unknown[] = []
  const calls = {
    get: (path: string) => path === '/api/whoami' ? Promise.resolve({ row_id: 'asha' })
      : path.startsWith('/api/saved_views') ? Promise.resolve({ views: [VIEW] }) : read(),
    put: (path: string, body: unknown) => { expect(path).toBe(NAVIGATION); puts.push(body); return Promise.resolve({ ok: true }) },
  } as unknown as PlatformCalls
  render(<PlatformProvider calls={calls}><SavedViewsBar table="pantry.item" filters={[]} onApply={() => {}} naming={false} onNamingChange={() => {}} /></PlatformProvider>)
  return puts
}

describe('stars on shared views', () => {
  test('read from the server, they can be changed, keeping the ones already there', async () => {
    const puts = bar(async () => ({ settings: { starredViews: ['v1'] } }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Add Low Stock to the sidebar' })).toBeEnabled())
    await userEvent.click(screen.getByRole('button', { name: 'Add Low Stock to the sidebar' }))
    await waitFor(() => expect(puts).toEqual([{ starredViews: ['v1', 'v2'] }]))
  })

  test('with the settings unreadable, no star changes', async () => {
    const puts = bar(() => Promise.reject(new Error('unavailable')))
    const star = await screen.findByRole('button', { name: 'Add Low Stock to the sidebar' })
    await new Promise((r) => setTimeout(r, 50))
    expect(star).toBeDisabled()
    await userEvent.click(star)
    expect(puts).toEqual([])
  })
})

/** The bar over the person's saved views, with one answer that a test can turn into a failure. */
function barOf(views: Record<string, unknown>[], answers: { whoami?: () => Promise<unknown>; remove?: () => Promise<unknown> } = {}, naming = false) {
  let stored: { starredViews: string[] } = { starredViews: [] }
  const calls = {
    get: (path: string) => path === '/api/whoami' ? (answers.whoami?.() ?? Promise.resolve({ row_id: 'asha' }))
      : path.startsWith('/api/saved_views') ? Promise.resolve({ views: [...views] }) : Promise.resolve({ settings: { ...stored } }),
    // As the server merges it: a save replaces the whole list of stars.
    put: (_path: string, body: typeof stored) => new Promise((done) => setTimeout(() => { stored = { ...stored, ...body }; done({ ok: true }) }, 20)),
    delete: () => answers.remove?.() ?? Promise.resolve({}),
  } as unknown as PlatformCalls
  const bar = (filters: ListFilter[], naming = false) => <PlatformProvider calls={calls}><SavedViewsBar table="pantry.item" filters={filters} onApply={() => {}} naming={naming} onNamingChange={() => {}} /></PlatformProvider>
  const { rerender } = render(bar([['shelf', '=', 'Top']], naming))
  return { stars: () => stored.starredViews, show: (filters: ListFilter[]) => rerender(bar(filters)) }
}

test('two views starred one straight after the other are both kept', async () => {
  const { stars } = barOf([VIEW, { ...VIEW, row_id: 'v3', label: 'Top Shelf' }])
  const first = await screen.findByRole('button', { name: 'Add Low Stock to the sidebar' })
  await waitFor(() => expect(first).toBeEnabled())
  await userEvent.click(first)
  // Until the first is saved the second waits, and says so by being off.
  const second = screen.getByRole('button', { name: 'Add Top Shelf to the sidebar' })
  expect(second).toBeDisabled()
  await waitFor(() => expect(second).toBeEnabled())
  await userEvent.click(second)
  await waitFor(() => expect(stars()).toEqual(['v2', 'v3']))
})

test('one failed read of who is signed in keeps the views and a name half written', async () => {
  let down = false
  barOf([VIEW], { whoami: () => down ? Promise.reject(new Error('Failed to fetch')) : Promise.resolve({ row_id: 'asha' }) }, true)
  await userEvent.type(await screen.findByRole('textbox', { name: 'View name' }), 'Half')
  down = true
  await act(async () => { window.dispatchEvent(new Event('focus')); await new Promise((r) => setTimeout(r, 20)) })
  expect(screen.getByRole('textbox', { name: 'View name' })).toHaveValue('Half')
  expect(screen.getByTestId('saved-view-chip')).toHaveTextContent('Low Stock')
})

test('a refused delete is said in the platform\'s words, until the person moves on', async () => {
  const { show } = barOf([{ ...VIEW, mine: true, shared: false }], { remove: () => Promise.reject(new PlatformRefusal('Saved view v2 does not exist', 404)) })
  await userEvent.click(await screen.findByRole('button', { name: 'Delete view Low Stock' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Saved view v2 does not exist')
  show([])
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test("a refusal about the Table's only view is still said once that view is gone", async () => {
  const views = [{ ...VIEW, mine: true, shared: false }]
  barOf(views, { remove: () => { views.length = 0; return Promise.reject(new PlatformRefusal('Saved view v2 does not exist', 404)) } })
  await userEvent.click(await screen.findByRole('button', { name: 'Delete view Low Stock' }))
  await waitFor(() => expect(screen.queryByTestId('saved-view-chip')).not.toBeInTheDocument())
  expect(screen.getByRole('alert')).toHaveTextContent('Saved view v2 does not exist')
})
