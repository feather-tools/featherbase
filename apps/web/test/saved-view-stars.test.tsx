// #1229, Codex review rounds 3 and 4: the person's stars on shared views live
// in their navigation settings. A star may change only once those settings were
// actually read from the server: before that, or after a failed read, the
// stars are unknown, and saving would overwrite them. #1665: the UI kit's bar.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, test } from 'vitest'
import { PlatformProvider, SavedViewsBar, type PlatformCalls } from '@featherbase/ui-kit'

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
