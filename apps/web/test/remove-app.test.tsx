// #1765: the page a System Manager removes a switched-off app from, in the real Admin against the in-process server,
// with made-up apps. What the removal itself does is proved in the server's app-removal.test.ts.
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, vi } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { discoverAppLibrary } from 'server/src/app-library'
import { sql } from 'server/src/db'
import { createTable } from 'server/src/table-engine'
import { appFolder, codeGone, install, link, save, switchOff, table, text } from 'server/test/app-removal-world'
import { grantRole } from 'server/test/fixtures'
import { appChoices } from './app-switcher'
import { holdResponses } from './held-requests'
import { test, expect, renderApp } from './pg-test'

const SHELF = 'storeroom.shelf'
const LONG = { timeout: 15_000 }
type Rendered = Awaited<ReturnType<typeof renderApp>>
const at = (view: Rendered) => (view.router as unknown as { state: { location: { href: string } } }).state.location.href
const back = (view: Rendered) => (view.router as unknown as { history: { back: () => void } }).history.back()
const page = (name = 'storeroom') => `/featherbase/admin/apps/${name}/remove`

afterEach(async () => {
  cleanup()
  await discoverAppLibrary([])
})

/** Two made-up apps: Annex, first in the list, and Storeroom with two rows. */
async function apps(admin: TestClient, extra: Record<string, unknown> = {}, files: Record<string, string> = {}, tables = [table(SHELF)]) {
  const annex = await appFolder('annex', [table('annex.note')], { title: 'Annex' })
  const storeroom = await appFolder('storeroom', tables, { title: 'Storeroom', ...extra }, files)
  await install(admin, [annex, storeroom], 'annex', 'storeroom')
  await save(admin, SHELF, { title: 'Bolts' })
  await save(admin, SHELF, { title: 'Nuts' })
  return { annex, storeroom }
}
const switchOn = (admin: TestClient) => admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true })
const choose = async (title: RegExp) =>
  userEvent.click(within(await screen.findByRole('navigation', { name: 'Available apps' }, LONG)).getByRole('button', { name: title }))
const card = (name: string) => screen.findByRole('region', { name }, LONG)
const confirmButton = () => screen.findByRole('button', { name: 'Remove Storeroom And Its Data' }, LONG)
const nameBox = () => screen.getByRole('textbox', { name: 'Type storeroom to confirm' })

/** The removal answers this, once, instead of reaching the server. */
function removalAnswers(answer: () => Response | Promise<Response>) {
  const real = globalThis.fetch
  let done = false
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    if (done || input !== '/api/remove_app') return real(input, init)
    done = true
    return answer()
  })
}

describe('reaching the page', () => {
  test('only an installed app that is switched off offers Remove App, also once its code is gone, and Back keeps it chosen', async ({ admin }) => {
    const { annex } = await apps(admin)
    await switchOff(admin, 'storeroom')
    await discoverAppLibrary([annex], null)
    await codeGone(annex)
    const view = await renderApp('/featherbase/admin/apps', admin)
    await choose(/Annex/)
    const on = screen.getByRole('region', { name: 'Annex details' })
    expect(within(on).getByRole('button', { name: 'Disable app' })).toBeInTheDocument()
    expect(within(on).queryByRole('link', { name: 'Remove App' })).not.toBeInTheDocument()

    await choose(/Storeroom/)
    const off = screen.getByRole('region', { name: 'Storeroom details' })
    expect(off).toHaveTextContent('its files are unavailable')
    expect(within(off).getByRole('button', { name: 'Enable app' })).toBeInTheDocument()
    await userEvent.click(within(off).getByRole('link', { name: 'Remove App' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Remove Storeroom' }, LONG)).toBeInTheDocument()
    expect(await screen.findByText('Version 0.1.0 · Switched off', {}, LONG)).toBeInTheDocument()
    expect(at(view)).toBe(page())

    back(view)
    expect(await screen.findByRole('region', { name: 'Storeroom details' }, LONG)).toBeInTheDocument()
    expect(at(view)).toBe('/featherbase/admin/apps?app=storeroom')
  })

  test('Cancel goes back to that app too, with nothing changed', async ({ admin }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    const view = await renderApp(page(), admin)
    await confirmButton()
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('region', { name: 'Storeroom details' }, LONG)).toHaveTextContent('Disabled')
    expect(at(view)).toBe('/featherbase/admin/apps?app=storeroom')
  })

  test('an app that is not installed, or that nobody has heard of, says so with a way back', async ({ admin }) => {
    const { storeroom } = await apps(admin)
    await switchOff(admin, 'storeroom')
    const { planId } = await admin.post<{ planId: string }>('/api/preview_app_removal', { name: 'storeroom' })
    await admin.post('/api/remove_app', { name: 'storeroom', planId, confirm: 'storeroom' })
    await discoverAppLibrary([storeroom], null)
    await renderApp(page(), admin)
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent('App storeroom is not installed')
    expect(await screen.findByRole('heading', { level: 1, name: 'Remove Storeroom' }, LONG)).toBeInTheDocument()
    cleanup()
    await renderApp(page('nowhere'), admin)
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent('App nowhere is not installed')
    expect(screen.queryByRole('textbox', { name: /to confirm/ })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: 'Back To Apps' }))
    expect(await screen.findByTestId('apps-page', {}, LONG)).toBeInTheDocument()
  })

  test('someone who is not a System Manager is sent away', async ({ admin, createUser }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await grantRole(admin, { role: 'Gardener', table: 'Garden', can_read: true })
    const view = await renderApp(page(), await createUser({ roles: ['Gardener'] }))
    await waitFor(() => expect(at(view)).toMatch(/^\/featherbase\/admin\/(home|all-tables)/), LONG)
    expect(screen.queryByText('What Goes')).not.toBeInTheDocument()
  })
})

describe('what it shows', () => {
  test('says it is working it out, and shows the reason and Try Again when that fails', async ({ admin }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    const held = holdResponses('/api/preview_app_removal')
    await renderApp(page(), admin)
    expect(await screen.findByText('Working out what goes and what stays…', {}, LONG)).toBeInTheDocument()
    await switchOn(admin)
    held.release()
    expect(await screen.findByRole('alert', {}, LONG)).toHaveTextContent('App storeroom is switched on. Switch it off first, then remove it')
    await switchOff(admin, 'storeroom')
    await userEvent.click(screen.getByRole('button', { name: 'Try Again' }))
    expect(await card('What Goes')).toBeInTheDocument()
  })

  test('lists each Table with its rows, what hangs on them, the roles with who holds them and the jobs', async ({ admin, createUser }) => {
    await apps(admin, {
      roles: ['Shelf Keeper', 'Shelf Auditor', 'Shelf Reader'], server: 'server.mjs',
      permissions: [{ table: SHELF, role: 'Shelf Keeper', operations: { read: '*' } }],
      jobs: [{ name: 'tidy', title: 'Tidy the Shelves', cadence: 'daily', description: 'Tidies' }],
    }, { 'server.mjs': `export const platformVersion = '2026-10'\nexport const actions = {}\nexport const reads = {}\nexport const jobs = { async tidy() {} }\n` })
    for (const roles of [['Shelf Keeper'], ['Shelf Keeper', 'Shelf Auditor']]) await createUser({ roles })
    for (const content of ['Low', 'Lower']) await save(admin, 'Comment', { ref_table: SHELF, ref_name: '1', content })
    for (const title of ['Long bolts', 'Short bolts']) await save(admin, SHELF, { ...await admin.get<Record<string, unknown>>(`/api/table/${SHELF}/1`), title })
    // Another app uses this role too, so it stays.
    await sql`update installed_app set roles = '["Shelf Reader"]' where name = 'annex'`
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)

    const goes = await card('What Goes')
    expect(screen.getByText('This deletes 2 rows for good.').closest('[role=alert]')).toHaveTextContent("It can't be undone. Nothing has been changed yet.")
    expect(within(goes).getByRole('row', { name: 'shelf 2' })).toBeInTheDocument()
    expect(goes).toHaveTextContent(/With them: .*2 comments/)
    expect(goes).toHaveTextContent(/2 entries in change history/)
    // The roles, who holds them and the jobs are named, so they are not counted a second time.
    expect(goes).not.toHaveTextContent(/\d has role|\d roles?\b|\d scheduled job/)
    expect(goes).toHaveTextContent('The role Shelf Keeper, which 2 people hold.')
    expect(goes).toHaveTextContent('The role Shelf Auditor, which 1 person holds.')
    expect(goes).toHaveTextContent('The job Tidy the Shelves.')
    expect(within(goes).getByRole('link', { name: 'Shelf Keeper' })).toHaveAttribute('href', '/featherbase/admin/table/role/row/Shelf%20Keeper')
    expect((await within(goes).findByRole('link', { name: 'Tidy the Shelves' }, LONG)).getAttribute('href')).toMatch(/\/table\/scheduled-job\/row\//)
    // A Table of an app that is off opens for nobody.
    expect(within(goes).queryByRole('link', { name: 'shelf' })).not.toBeInTheDocument()

    const stays = await card('What Stays')
    expect(stays).toHaveTextContent('The role Shelf Reader The app annex uses it too')
    expect(within(stays).getByRole('link', { name: 'Shelf Reader' })).toBeInTheDocument()
    expect(stays).toHaveTextContent('The Access Log It keeps who removed this app, and when')
    expect(within(stays).getByRole('link', { name: 'Access Log' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'What Changes' })).not.toBeInTheDocument()
  })

  test('leaves out what there is none of', async ({ admin }) => {
    await apps(admin)
    await admin.delete(`/api/table_def/${SHELF}`)
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    const goes = await card('What Goes')
    expect(goes).not.toHaveTextContent('The role')
    expect(goes).not.toHaveTextContent('The job')
    expect(within(goes).queryByRole('table')).not.toBeInTheDocument()
    expect(goes).toHaveTextContent('The app itself.')
  })

  test('says what changes in Tables that stay, and links only those that open', async ({ admin }) => {
    await createTable({ name: 'Yard', module: 'Places', columns: [text('title')] })
    await createTable({ name: 'Memo', module: 'Places', columns: [text('title'), { column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' },
      { column_name: 'about', column_type: 'Reference', table_column: 'about_table' }] })
    await apps(admin, {}, {}, [table(SHELF), table('storeroom.line', [text('item')], { kind: 'sub_table' }),
      table('Yard', [text('title'), link('shelf', SHELF), { column_name: 'lines', label: 'Lines', column_type: 'Sub-table', row_table: 'storeroom.line' }])] as ReturnType<typeof table>[])
    await save(admin, 'Yard', { title: 'North', shelf: '1' })
    await save(admin, 'Memo', { title: 'Order more', about_table: SHELF, about: '1' })
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    const changes = await card('What Changes')
    expect(changes).toHaveTextContent('Memo The link in about is emptied in 1 row')
    expect(changes).toHaveTextContent('Yard The link in shelf becomes plain text in 1 row')
    expect(changes).toHaveTextContent('Yard The column lines goes')
    expect(await within(changes).findByRole('link', { name: 'Memo' }, LONG)).toHaveAttribute('href', '/featherbase/admin/table/memo')
    expect(within(changes).queryByRole('link', { name: 'Yard' })).not.toBeInTheDocument()
    expect(await card('What Stays')).toHaveTextContent('Yard The app took it over. It keeps its rows, is an ordinary Table again, and stays under Storeroom in the sidebar')
  })

  test('names what stands in the way with no way to confirm, and Check Again looks afresh', async ({ admin }) => {
    await apps(admin)
    await createTable({ name: 'Order', module: 'Places', columns: [text('title'), link('shelf', SHELF)] })
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    const notice = (await screen.findByText("Storeroom can't be removed yet", {}, LONG)).closest('[role=status]')
    expect(notice).toHaveTextContent('Order.shelf links to storeroom.shelf. Remove that link first')
    expect(within(notice as HTMLElement).getByRole('link', { name: 'Order' })).toHaveAttribute('href', '/featherbase/admin/table/order')
    expect(within(notice as HTMLElement).getAllByRole('link')).toHaveLength(1)
    expect(screen.queryByRole('textbox', { name: /to confirm/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /And Its Data/ })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Back To Apps' })).toHaveAttribute('href', '/featherbase/admin/apps?app=storeroom')
    await admin.put('/api/table_def/Order', { name: 'Order', columns: [text('title')], remove_columns: ['shelf'] })
    await userEvent.click(screen.getByRole('button', { name: 'Check Again' }))
    expect(await confirmButton()).toBeDisabled()
    expect(notice).not.toBeInTheDocument()
  })

  test('links the record and the role that stand in the way, and leaves a Table that does not open as text', async ({ admin }) => {
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await createTable({ name: 'Memo Line', kind: 'sub_table', module: 'Places', columns: [{ column_name: 'about_table', column_type: 'Reference', reference_table: 'Table' }] })
    await createTable({ name: 'Memo', module: 'Places', columns: [text('title'), { column_name: 'lines', column_type: 'Sub-table', row_table: 'Memo Line' }] })
    await apps(admin, { permissions: [{ table: 'Garden', role: 'All', operations: { read: '*' } }] })
    const [{ row_id }] = await sql`select row_id from permission where owner_app = 'storeroom' and ref_table = 'Garden'`
    await grantRole(admin, { role: 'Gardener', table: 'Garden', can_read: true })
    await sql`update permission set requires_permission = ${row_id} where role = 'Gardener'`
    await save(admin, 'Memo', { title: 'Order more', lines: [{ about_table: SHELF }] })
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    const notice = (await screen.findByText("Storeroom can't be removed yet", {}, LONG)).closest('[role=status]') as HTMLElement
    expect(notice).toHaveTextContent('The access of Gardener on Garden depends on a grant this app made. Remove that access first')
    expect(notice).toHaveTextContent("1 row of Memo Line name one of its Tables in about_table and can't be cleared from here. Clear them first")
    expect(within(notice).getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Gardener', '/featherbase/admin/table/role/row/Gardener'], ['Garden', '/featherbase/admin/table/garden']])
  })
})

describe('leaving while it is being removed', () => {
  /** Confirms, leaves for a new Garden before the answer comes, and starts to fill it in. */
  async function leave(admin: TestClient, meanwhile = async () => {}) {
    await createTable({ name: 'Garden', module: 'Places', columns: [text('title')] })
    await apps(admin)
    await switchOff(admin, 'storeroom')
    const view = await renderApp(page(), admin)
    await userEvent.type((await confirmButton(), nameBox()), 'storeroom')
    const held = holdResponses('/api/remove_app')
    await userEvent.click(await confirmButton())
    await held.asked
    await (view.router as unknown as { navigate: (to: { to: string }) => Promise<void> }).navigate({ to: '/featherbase/admin/table/garden/new' })
    const title = await screen.findByRole('textbox', { name: /title/i }, LONG)
    await userEvent.type(title, 'Half a na')
    await meanwhile()
    return { view, title, release: held.release }
  }
  const stillThere = ({ view, title }: { view: Rendered; title: HTMLElement }) => {
    expect(at(view)).toBe('/featherbase/admin/table/garden/new')
    expect(title).toBeInTheDocument()
    expect(title).toHaveValue('Half a na')
  }

  test('says it was removed and refreshes the rest, and leaves the person where they are', async ({ admin }) => {
    const left = await leave(admin)
    // The app switcher's list, which this page shows too.
    const asked = () => vi.mocked(globalThis.fetch).mock.calls.filter(([to]) => to === '/api/app_catalog').length
    const before = asked()
    left.release()
    expect(await screen.findByText('Storeroom was removed, with its data.', {}, LONG)).toBeInTheDocument()
    stillThere(left)
    expect(asked()).toBeGreaterThan(before)
  })

  test('says that it was not removed, and why', async ({ admin }) => {
    const left = await leave(admin, async () => { await createTable({ name: 'Order', module: 'Places', columns: [link('shelf', SHELF)] }) })
    left.release()
    expect(await screen.findByText("Storeroom was not removed. App storeroom can't be removed yet. Order.shelf links to storeroom.shelf. Remove that link first", {}, LONG)).toBeInTheDocument()
    stillThere(left)
  })

  test('says so when nobody can tell whether it was removed', async ({ admin }) => {
    const left = await leave(admin, async () => { await switchOn(admin) })
    left.release()
    expect(await screen.findByText("Can't tell whether Storeroom was removed. App storeroom is switched on. Switch it off first, then remove it", {}, LONG)).toBeInTheDocument()
    stillThere(left)
  })
})

describe('confirming', () => {
  test('an app that was switched on meanwhile is not removed, and the page says why', async ({ admin }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    await confirmButton()
    await switchOn(admin)
    await userEvent.type(nameBox(), 'storeroom')
    await userEvent.click(await confirmButton())
    expect(await screen.findByText('App storeroom is switched on. Switch it off first, then remove it', {}, LONG)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /And Its Data/ })).not.toBeInTheDocument()
  })

  test('needs the exact name, can be pressed once, and lands on Apps with the app gone from the switcher', async ({ admin }) => {
    const { storeroom } = await apps(admin)
    await switchOff(admin, 'storeroom')
    await discoverAppLibrary([storeroom], null)
    const view = await renderApp(page(), admin)
    const button = await confirmButton()
    expect(button).toBeDisabled()
    for (const near of ['Storeroom', 'storeroom ', 'storeroo']) {
      await userEvent.clear(nameBox())
      await userEvent.type(nameBox(), near)
      expect(button).toBeDisabled()
    }
    await userEvent.clear(nameBox())
    await userEvent.type(nameBox(), 'storeroom')
    expect(button).toBeEnabled()
    const held = holdResponses('/api/remove_app')
    // With the keyboard alone, from the name box.
    await userEvent.tab()
    expect(button).toHaveFocus()
    await userEvent.keyboard('{Enter}')
    await held.asked
    expect(button).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()
    expect(nameBox()).toBeDisabled()
    held.release()
    expect(await screen.findByText('Storeroom was removed, with its data.', {}, LONG)).toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Storeroom details' }, LONG)).toHaveTextContent('Not installed')
    expect(at(view)).toBe('/featherbase/admin/apps?app=storeroom')
    expect(await appChoices(screen)).not.toContain('Storeroom')
    expect(await sql`select 1 from installed_app where name = 'storeroom'`).toEqual([])
  })

  test('a failure shows the reason and says nothing was removed', async ({ admin }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    await confirmButton()
    await userEvent.type(nameBox(), 'storeroom')
    removalAnswers(() => Response.json({ error: { type: 'InternalError', message: 'The disk is full' } }, { status: 500 }))
    await userEvent.click(await confirmButton())
    expect(await screen.findByText('Nothing was removed.', {}, LONG)).toBeInTheDocument()
    expect(screen.getByText('Nothing was removed.').closest('[role=alert]')).toHaveTextContent('The disk is full')
    expect(await confirmButton()).toBeEnabled()
    await userEvent.click(await confirmButton())
    expect(await screen.findByText('Storeroom was removed, with its data.', {}, LONG)).toBeInTheDocument()
  })

  test('something that now stands in the way is shown instead of the name box', async ({ admin }) => {
    await apps(admin)
    await switchOff(admin, 'storeroom')
    await renderApp(page(), admin)
    await confirmButton()
    await createTable({ name: 'Order', module: 'Places', columns: [link('shelf', SHELF)] })
    await userEvent.type(nameBox(), 'storeroom')
    await userEvent.click(await confirmButton())
    expect(await screen.findByText("Storeroom can't be removed yet", {}, LONG)).toBeInTheDocument()
    expect(screen.getByText('Something changed since this page was read, so nothing was removed.').closest('[tabindex]')).toHaveFocus()
    expect(screen.queryByRole('button', { name: /And Its Data/ })).not.toBeInTheDocument()
  })
})
