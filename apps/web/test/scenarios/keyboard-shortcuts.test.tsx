// keyboard-shortcuts' fenced scenarios (#1251), on the real Admin in jsdom
// against the in-process server. Each test is one scenario of
// openspec/specs/keyboard-shortcuts/spec.md, step by step. Collapsing the
// sidebar is the shortcut they teach: it is on every Admin page.
//
// What only a real browser can witness (where the tip lands, that it covers no
// header button) is the e2e test's.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, vi } from 'vitest'
import { DAY_MS, SHORTCUT_SETTINGS } from 'shared'
import { Comments, PlatformProvider, fmtDay, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { ORDER, conversationWorld, one } from 'server/test/conversation-world'
import { scenarioFor } from 'server/test/scenario'
import { clearSession, setSession } from '../../src/lib/api'
import { startFinishKey } from '../../src/lib/finish-key'
import { test, expect, onScreen, renderApp } from '../pg-test'

type Admin = Parameters<typeof renderApp>[1]
const scenario = scenarioFor(test, 'keyboard-shortcuts')
const WAIT = { timeout: 8000 }
const KEY = /^(⌘B|Ctrl\+B)$/

beforeEach(() => localStorage.clear())
afterEach(() => vi.useRealTimers())

async function openAdmin(admin: Admin) {
  await renderApp('/featherbase/admin/all-tables', admin)
  return screen.findByTestId('sidebar-collapse', {}, WAIT)
}
const openList = () => {
  fireEvent.keyDown(document.body, { key: '?', shiftKey: true })
  return screen.findByRole('dialog', { name: 'Keyboard Shortcuts' })
}
const sidebarRow = (list: HTMLElement) => within(list).getByText('Collapse Or Expand The Sidebar').closest('[data-shortcut-row]') as HTMLElement
async function clickSidebar(times: number) {
  const control = await screen.findByTestId('sidebar-collapse', {}, WAIT)
  for (let i = 0; i < times; i++) await userEvent.click(control)
}
const seed = (admin: Admin, learning: unknown) => admin.put(`/api/user_settings/${SHORTCUT_SETTINGS}`, learning)

describe('keyboard-shortcuts', () => {
  scenario("Looking up the page's shortcuts", async ({ admin }, step) => {
    await step('the user is on an Admin page with the sidebar', () => openAdmin(admin))
    let list!: HTMLElement
    await step('the user opens the list of keyboard shortcuts', async () => {
      list = await openList()
    })
    await step('the list includes collapsing the sidebar with its key', () => {
      expect(within(sidebarRow(list)).getByText(KEY)).toBeInTheDocument()
    })
    await step("the sidebar's control shows that key next to it", async () => {
      const badge = await screen.findByTestId('shortcut-badge-sidebar')
      expect(badge).toHaveTextContent(KEY)
    })
  })

  scenario('Collapsing the sidebar by mouse three times', async ({ admin }, step) => {
    await step('the user has never collapsed the sidebar with its key', () => openAdmin(admin))
    await step('the user collapses or expands the sidebar with the mouse three times in a row', async () => {
      await clickSidebar(2)
      expect(screen.queryByRole('status', { name: 'Tip' })).toBeNull()
      await clickSidebar(1)
    })
    await step('a tip names the key for collapsing the sidebar', async () => {
      const tip = await screen.findByRole('status', { name: 'Tip' }, WAIT)
      expect(tip).toHaveTextContent(/Press (⌘B|Ctrl\+B) to collapse or expand the sidebar\./)
    })
  })

  scenario('Going back to the mouse a day later', async ({ admin }, step) => {
    await step('the user collapsed the sidebar with its key two days ago', async () => {
      await seed(admin, { use: { sidebar: { keys: 1, mouse: 0, shown: 0, lastKey: Date.now() - 2 * DAY_MS } } })
      await openAdmin(admin)
    })
    await step('the user collapses or expands the sidebar with the mouse three times in a row', () => clickSidebar(3))
    await step('a reminder says they have used the mouse three times since they last used the key', async () => {
      const reminder = await screen.findByRole('status', { name: 'Reminder' }, WAIT)
      expect(reminder).toHaveTextContent(/You've done this by mouse 3 times since you last used (⌘B|Ctrl\+B)\./)
    })
    await step('the list of shortcuts shows collapsing the sidebar as slipping', async () => {
      const list = await openList()
      expect(sidebarRow(list)).toHaveTextContent('Slipping · mouse 3× since')
    })
  })

  // The spec's dates are an example: the test quiets tips today and expects
  // them back 30 days on. The server checks the session against the real
  // clock, so only the page's clock is moved forward, after the quiet.
  scenario('Quieting tips twice', async ({ admin }, step) => {
    const today = Date.now()
    await step('the user quieted tips once before', async () => {
      await seed(admin, { quiets: 1 })
      await openAdmin(admin)
    })
    await step('the user quiets tips from a tip on 17-Nov-2026', async () => {
      await clickSidebar(3)
      const tip = await screen.findByRole('status', { name: 'Tip' }, WAIT)
      await userEvent.click(within(tip).getByRole('button', { name: 'Quiet Tips For A Month' }))
    })
    await step('no tip appears until 17-Dec-2026', async () => {
      const until = fmtDay(new Date(today + 30 * DAY_MS))
      expect(await screen.findByText(`Tips are quiet until ${until}. They come back after that.`)).toBeInTheDocument()
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(today + 29 * DAY_MS)
      await clickSidebar(12)
      expect(screen.queryByRole('status', { name: 'Tip' })).toBeNull()
    })
  })

  scenario('Signing in on another computer', async ({ admin }, step) => {
    await step('the user collapsed the sidebar with its key on one computer', async () => {
      await openAdmin(admin)
      expect(fireEvent.keyDown(document.body, { key: 'b', ctrlKey: true })).toBe(false)
      // Leaving the page sends what was learnt at once.
      cleanup()
      await waitFor(async () => {
        const stored = await admin.get<{ settings: { use?: { sidebar?: { keys: number } } } | null }>(`/api/user_settings/${SHORTCUT_SETTINGS}`)
        expect(stored.settings?.use?.sidebar?.keys).toBe(1)
      }, WAIT)
    })
    let list!: HTMLElement
    await step('the user signs in on another computer and opens the list of keyboard shortcuts', async () => {
      localStorage.clear()
      await openAdmin(admin)
      list = await openList()
    })
    await step('collapsing the sidebar shows as in use', () => waitFor(() => expect(sidebarRow(list)).toHaveTextContent('In Use · 1×')))
  })

  // #1894: the listener is the page entries' (src/main.tsx, src/bar/main.tsx); test/setup.ts puts it on as they do.
  scenario('Meena saves a record without the mouse', async ({ admin }, step) => {
    let row!: { row_id: string }
    await step('Meena is writing in a long text of a record', async () => {
      startFinishKey()
      await admin.post('/api/table_def', { name: 'Finish Key Task', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }, { column_name: 'details', column_type: 'Text', label: 'Details' }] })
      row = await admin.post('/api/save_row', { table: 'Finish Key Task', row: { title: 'Racks', details: 'Two' } })
      await renderApp(`/featherbase/admin/table/finish-key-task/row/${row.row_id}`, admin)
      const box = await waitFor(() => { const found = document.querySelector('textarea[data-field=details]'); expect(found).toHaveValue('Two'); return found! }, WAIT)
      await userEvent.type(box, ' racks')
    })
    await step('Meena presses Ctrl+Enter', () => userEvent.keyboard('{Control>}{Enter}{/Control}'))
    await step('the record is saved', () => waitFor(async () =>
      expect((await admin.get<{ details: string }>(`/api/table/${encodeURIComponent('Finish Key Task')}/${row.row_id}`)).details).toBe('Two racks'), WAIT))
  })

  scenario('A half-written comment under the text being changed', async ({ admin, createUser }, step) => {
    const w = await conversationWorld(admin, createUser), saved: string[] = []
    await step(/^a comment is half written under a description/, async () => {
      await admin.post('/api/save_row', { table: 'Metadata Override', row: { table_name: ORDER, property: 'enable_discussion', value: 'true' } })
      startFinishKey()
      setSession(w.asha.token!, { row_id: w.asha.user!, email: null, full_name: null })
      signPageCallsAs({ storedSignIn: true })
      render(<PlatformProvider calls={pageCalls}>
        <div><textarea aria-label="Description" onBlur={(e) => saved.push(e.target.value)} /></div>
        <Comments table={w.racks.table} row={w.racks.row_id} />
      </PlatformProvider>)
      await onScreen().clickButton('Write a comment').fillIn('Write a comment. Use @ to name someone.', 'Not ready yet')
    })
    await step(/^Meena changes the description/, () => userEvent.type(screen.getByRole('textbox', { name: 'Description' }), 'Two racks{Control>}{Enter}{/Control}'))
    await step('the description is saved and the comment is not sent', async () => {
      expect(saved).toEqual(['Two racks'])
      expect(screen.getByRole('textbox', { name: /^Write a comment/ })).toHaveValue('Not ready yet')
      expect(await one(w.asha, w.racks, 'Not ready yet')).toBeUndefined()
    })
    cleanup(); clearSession(); signPageCallsAs({})
  })

  scenario('Asha looks up how to send', async ({ admin }, step) => {
    let list!: HTMLElement
    await step('Asha opens the list of keyboard shortcuts', async () => { startFinishKey(); await openAdmin(admin); list = await openList() })
    await step('it says which keys save or send what she is writing', () =>
      expect(within(list).getByText('Save Or Send What You Are Writing').closest('[data-shortcut-row]')).toHaveTextContent(/Ctrl\+Enter|⌘ Enter/))
  })
})

test('a new record is saved from its long text', async ({ admin }) => {
  startFinishKey()
  await admin.post('/api/table_def', { name: 'Finish Key New', id_pattern: 'FK-.###', columns: [{ column_name: 'title', column_type: 'Data', label: 'Title' }, { column_name: 'details', column_type: 'Text', label: 'Details' }] })
  await renderApp('/featherbase/admin/table/finish-key-new/new', admin)
  await userEvent.type(await waitFor(() => { const found = document.querySelector('textarea[data-field=details]'); expect(found).not.toBeNull(); return found! }, WAIT), 'Two racks{Control>}{Enter}{/Control}')
  await waitFor(async () => expect((await admin.get<{ data: { details: string }[] }>('/api/table/Finish%20Key%20New?fields=%5B%22details%22%5D')).data).toEqual([{ details: 'Two racks' }]), WAIT)
})
