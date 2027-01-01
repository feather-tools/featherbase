// running-an-instance (#1960): what a page shows that was open while the site was updated, while it switches over, and
// when it stops working. The Admin and the platform's bar in jsdom against the in-process server, with a real upgrade of
// a made-up app. What the server answers is apps/server/test/scenarios/open-pages-after-an-update.test.ts; files that
// change under a page, and the page really loading again, need a browser: apps/web/tours/open-over-an-update.tour.ts.
//
// why raw: the bar and the record pane live in shadow roots of an app's page, and a tab left and come back to has no word in
// the Session.
import { resolve } from 'node:path'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { COLUMN_TYPE_VALUES } from 'server/src/meta'
import { afterEach, beforeEach, describe, expect, onTestFinished, vi } from 'vitest'
import { SIDEBAR_ROWS_GLOBAL, SITE_VERSION_PATH, withOpenRecord } from 'shared'
import type { TestClient } from 'feather-testing-postgres'
import { loadInstalledApps } from 'server/src/apps'
import { sql } from 'server/src/db'
import { discoverPackages } from 'server/src/runtime-packages'
import { PAGE_WORDS } from 'server/src/site-version'
import { registerScriptReport } from 'server/src/script-report'
import { scenarioFor } from 'server/test/scenario'
import { AddBox, ColumnControl, columnControls, pageCalls, signPageCallsAs } from '@featherbase/ui-kit'
import { setSidebarRows } from '@featherbase/ui-kit/sidebar'
import { readRowTitles } from '../../../../packages/ui-kit/src/platform-reads'
import { commentBox } from '../comment-box'
import { openSwitcher, switcherButton } from '../app-switcher'
import { barOver, closeBar, left, recordOpen } from '../app-with-bar'
import { renderApp, test } from '../pg-test'
import { clearSession, setSession } from '../../src/lib/api'
import { rowTitleQuery } from '../../src/lib/row-titles'
import { installDeployWait } from '../../src/lib/deploy-wait'
import { checkPageAge, mayLoseSomething, watchPageAge } from '../../src/lib/page-age'
import { pageLoad } from '../../src/lib/page-load'
import { reportCrash } from '../../src/lib/page-crash'

const scenario = scenarioFor(test, 'running-an-instance')
const V1 = resolve('../..', 'test-apps/fixtures/notebook-v1'), V2 = resolve('../..', 'test-apps/fixtures/notebook-v2')
const ERRANDS = resolve('../..', 'test-apps/errands'), PLANNER_APP = resolve('../..', 'test-apps/planner')
const PLANNER = { name: 'planner', title: 'Planner' }
const UPDATED = 'The site was just updated. Load the page again to go on.'
const LONG = 60_000, SOON = { timeout: 15_000 }

// What both page entries do first (main.tsx, bar/main.tsx).
let stop: () => void
beforeEach(() => { stop = watchPageAge() })
afterEach(() => {
  closeBar(); cleanup(); stop()
  vi.restoreAllMocks(); clearSession()
  document.querySelectorAll('.app-page').forEach((el) => el.remove())
  window.history.replaceState(null, '', '/')
})

/** A made-up app at its first version, with one page in it. */
async function notebook(admin: TestClient) {
  await discoverPackages([V1])
  await admin.post('/api/install_app', { name: 'notebook' })
  return admin.post<{ row_id: string }>('/api/save_row', { table: 'notebook.page', row: { page_name: 'Lakeside delivery' } })
}
async function updateIt(admin: TestClient) {
  await discoverPackages([V1, V2]); await loadInstalledApps()
  const { planId } = await admin.post<{ planId: string }>('/api/preview_app_upgrade', { name: 'notebook', version: '2.0.0' })
  await admin.post('/api/upgrade_app', { name: 'notebook', version: '2.0.0', planId })
  await admin.post('/api/activate_app_upgrade', { name: 'notebook', version: '2.0.0' })
}
/** The person is back at the tab, after `minutes` on another. */
async function backAfter(minutes: number) {
  const now = vi.spyOn(Date, 'now'), at = Date.now(), seen = vi.spyOn(document, 'visibilityState', 'get')
  const turn = (state: DocumentVisibilityState, when: number) => { seen.mockReturnValue(state); now.mockReturnValue(when); document.dispatchEvent(new Event('visibilitychange')) }
  await act(async () => { turn('hidden', at); turn('visible', at + minutes * 60_000); now.mockRestore(); await checkPageAge() })
  seen.mockRestore()
}
const reloads = () => vi.spyOn(pageLoad, 'reload').mockImplementation(() => {})
const notice = () => within(screen.getByTestId('site-updated'))
/** An app's own page: its root, and the bar over it. */
function appPage(as: TestClient) {
  const root = Object.assign(document.createElement('main'), { className: 'app-page', textContent: 'Plan for today' })
  document.body.append(root)
  return { root, ...barOver(PLANNER, as) }
}

describe('an open page says that the site was updated', () => {
  scenario('The site is updated under an open page', async ({ admin }, step) => {
    const reload = reloads()
    let bar!: ReturnType<typeof appPage>['bar']
    await step(/has a page of an app open/, async () => { await notebook(admin); ({ bar } = appPage(admin)); await checkPageAge() })
    expect(bar.queryByTestId('site-updated')).toBeNull()
    await step('the site is updated', async () => { await updateIt(admin); await backAfter(1) })
    await step(/was just updated, and offers/, async () => { expect(await bar.findByTestId('site-updated')).toHaveTextContent(UPDATED) })
    await step('they load it again', () => userEvent.click(bar.getByRole('button', { name: 'Load Again' })))
    await step(/the new version and says nothing/, async () => {
      expect(reload).toHaveBeenCalledTimes(1)
      closeBar(); stop(); clearSession(); stop = watchPageAge()
      const { bar: fresh, sidebar } = barOver(PLANNER, admin)
      await checkPageAge()
      await switcherButton(sidebar, SOON)
      expect(fresh.queryByTestId('site-updated')).toBeNull()
    })
  }, LONG)

  scenario('Something typed is not saved', async ({ admin }, step) => {
    const reload = reloads()
    let box!: HTMLElement, bar!: ReturnType<typeof appPage>['bar']
    await step(/typed in a page and not saved/, async () => {
      await notebook(admin)
      const page = appPage(admin)
      bar = page.bar
      box = page.root.appendChild(document.createElement('textarea'))
      await checkPageAge()
      await userEvent.type(box, 'Call the depot')
    })
    await step('the site is updated', async () => { await updateIt(admin); await backAfter(1) })
    await step('they choose to load the page again', async () => userEvent.click(await bar.findByRole('button', { name: 'Load Again' })))
    await step(/asked before anything is lost/, () => {
      expect(bar.getByRole('alertdialog', { name: 'Load the page again?' })).toBeInTheDocument()
      expect(reload).not.toHaveBeenCalled()
    })
    // Like every question of the platform's (#1991): the focus is on the safe answer, and Escape is that answer.
    await waitFor(() => expect(box.ownerDocument.activeElement!.shadowRoot!.activeElement).toBe(bar.getByRole('button', { name: 'Stay' })))
    await userEvent.keyboard('{Escape}')
    await waitFor(() => expect(bar.queryByRole('alertdialog')).toBeNull())
    expect(reload).not.toHaveBeenCalled()
    await userEvent.click(bar.getByRole('button', { name: 'Load Again' }))
    await step('they choose to stay', () => userEvent.click(bar.getByRole('button', { name: 'Stay' })))
    await step(/still there/, () => {
      expect(box).toHaveValue('Call the depot')
      expect([bar.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 0])
    })
  }, LONG)

  test("an answer of a later version that this page can't read is no news, and no error", async ({ admin }) => {
    await notebook(admin)
    await renderApp('/featherbase/admin/table/Person', admin)
    await checkPageAge()
    // A built page names its own files; put here once it has asked the real server, which may have been built too.
    const own = Object.assign(document.createElement('script'), { type: 'text/plain' })
    own.setAttribute('src', '/assets/index-made0up1.js')
    document.head.append(own)
    onTestFinished(() => own.remove())
    const real = window.fetch
    for (const answer of [{}, { apps: ['notebook@2.0.0'] }, { files: {} }, { files: { admin: 'another' }, versions: [] }]) {
      const given = vi.spyOn(window, 'fetch').mockImplementation(async (...asked) => String(asked[0]).endsWith(SITE_VERSION_PATH) ? Response.json(answer) : real(...asked))
      await expect(checkPageAge()).resolves.toBeUndefined()
      given.mockRestore()
    }
    expect(screen.queryByTestId('site-updated')).toBeNull()
  }, LONG)

  scenario('An app is added to the site', async ({ admin }, step) => {
    await step('a person has a page open', async () => { await notebook(admin); await renderApp('/featherbase/admin/table/Person', admin); await checkPageAge() })
    await step('an app is added to the site', async () => {
      await discoverPackages([V1, ERRANDS])
      await admin.post('/api/install_app', { name: 'errands' })
      await backAfter(1)
    })
    await step(/says nothing of an update/, () => expect(screen.queryByTestId('site-updated')).toBeNull())
  }, LONG)
})

describe('a page from before an update is refused in plain words', () => {
  scenario('A change saved from before the update', async ({ admin }, step) => {
    const reload = reloads()
    let record!: Awaited<ReturnType<typeof recordOpen>>
    await step(/a record open from before/, async () => {
      const { row_id } = await notebook(admin)
      window.history.replaceState(null, '', withOpenRecord('/planner/', { table: 'notebook.page', row: row_id }))
      appPage(admin)
      record = await recordOpen('Lakeside delivery')
      await userEvent.click(await record.findByRole('button', { name: 'Edit' }))
      await record.findByDisplayValue('Lakeside delivery')
      await updateIt(admin)
    })
    await step('they save a change to it', async () => {
      fireEvent.change(record.getByDisplayValue('Lakeside delivery'), { target: { value: 'Lakeside delivery at noon' } })
      await userEvent.click(record.getByRole('button', { name: 'Save' }))
    })
    await step(/just updated and that the page must be loaded/, async () => { expect(await record.findByTestId('save-refusal', undefined, SOON)).toHaveTextContent(UPDATED) })
    await step(/offered where the save was refused/, () => {
      expect(within(record.getByTestId('save-refusal')).getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
      expect(record.getByDisplayValue('Lakeside delivery at noon')).toBeInTheDocument()
      expect(reload).not.toHaveBeenCalled()
    })
  }, LONG)

  test("the Admin's own form offers the same where a save is refused", async ({ admin }) => {
    const { row_id } = await notebook(admin)
    await renderApp(`/featherbase/admin/table/notebook.page/row/${row_id}`, admin)
    const name = await screen.findByDisplayValue('Lakeside delivery', undefined, SOON)
    await updateIt(admin)
    await userEvent.type(name, ' at noon')
    await userEvent.click(screen.getByTestId('form-save'))
    await waitFor(() => expect(screen.getByTestId('form-banner')).toHaveTextContent(UPDATED), SOON)
    expect(screen.getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
    expect(name).toHaveValue('Lakeside delivery at noon')
  }, LONG)

  scenario('A record opened from before the update', async ({ admin }, step) => {
    let row = ''
    await step(/an app open from before another app was updated/, async () => {
      row = (await notebook(admin)).row_id
      await switcherButton(appPage(admin).sidebar, SOON)
      await checkPageAge()
      await updateIt(admin)
    })
    await step('they open a record of the updated app', () => act(async () => { window.history.pushState(null, '', withOpenRecord('/planner/', { table: 'notebook.page', row })) }))
    await step(/and not that they can't see the record/, async () => {
      const pane = await waitFor(() => {
        const shown = document.querySelector('featherbase-record')?.shadowRoot?.querySelector<HTMLElement>('.record-root')
        expect(shown).toHaveTextContent('The site was just updated. Load the page again to see this record.')
        return shown!
      }, SOON)
      expect(pane).not.toHaveTextContent("can't see")
      expect(within(pane).getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
    })
  }, LONG)

  test("neither an app's page nor the Admin takes the name of a record of an updated app for one the person may not see", async ({ admin }) => {
    const { row_id } = await notebook(admin)
    localStorage.setItem('fc_token', admin.token!)
    signPageCallsAs({ storedSignIn: true, app: 'notebook@1.0.0' })
    onTestFinished(() => signPageCallsAs({}))
    const row = { table: 'notebook.page', row_id }
    expect([...await readRowTitles(pageCalls, [row])]).toEqual([[expect.any(String), 'Lakeside delivery']])
    setSession(admin.token!, { row_id: 'Administrator', email: '', full_name: null })
    const inTheAdmin = () => new QueryClient().fetchQuery({ ...rowTitleQuery(row.table, row.row_id), retry: false })
    expect(await inTheAdmin()).toBe('Lakeside delivery')
    await updateIt(admin)
    await expect(readRowTitles(pageCalls, [row])).rejects.toThrow()
    await expect(inTheAdmin()).rejects.toThrow()
  }, LONG)
})

describe('a page loads itself again only where nothing is lost', () => {
  scenario('Moving to another page of the Admin', async ({ admin }, step) => {
    const reload = reloads()
    let router!: Awaited<ReturnType<typeof renderApp>>['router']
    await step(/the Admin open from before an update/, async () => {
      await notebook(admin);
      ({ router } = await renderApp('/featherbase/admin/table/Person', admin))
      await checkPageAge()
      await updateIt(admin); await backAfter(1)
      await screen.findByTestId('site-updated')
      // Only what the same page shows changes: nobody is moved for that.
      await act(() => router.navigate({ to: '/featherbase/admin/table/Person?sort=full_name' }))
      expect(reload).not.toHaveBeenCalled()
    })
    await step(/move to another/, () => act(async () => { void router.navigate({ to: '/featherbase/admin/table/Role' }) }))
    await step(/arrives in the new version/, () => waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1)
      expect((router.state as { location: { pathname: string } }).location.pathname).toBe('/featherbase/admin/table/Role')
    }))
  }, LONG)

  scenario('A report being read', async ({ admin }, step) => {
    const reload = reloads()
    registerScriptReport({
      name: 'issue1960-deliveries', filters: [{ column_name: 'note', label: 'Note', column_type: 'Data' }],
      execute: async (filters) => ({ columns: ['shown'], rows: [{ shown: `for ${String(filters.note ?? 'everyone')}` }] }),
    })
    await step(/chosen what a report shows/, async () => {
      await notebook(admin)
      await admin.post('/api/save_row', { table: 'Report', row: { row_id: 'Deliveries', ref_table: 'Person', report_type: 'Script Report', report_script: 'issue1960-deliveries' } })
      await renderApp('/featherbase/admin/script-report/Deliveries', admin)
      await checkPageAge()
      await userEvent.type(await screen.findByTestId('sr-filter-note', undefined, SOON), 'Lakeside')
      await userEvent.click(screen.getByTestId('script-report-run'))
      await screen.findByText('for Lakeside', undefined, SOON)
    })
    await step(/updated while they are on another tab/, () => updateIt(admin))
    await step('they come back', () => backAfter(60))
    await step(/as they left it/, async () => {
      await screen.findByTestId('site-updated')
      expect(notice().getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
      expect(screen.getByText('for Lakeside')).toBeInTheDocument()
      expect(reload).not.toHaveBeenCalled()
    })
  }, LONG)

  scenario('A page left alone', async ({ admin }, step) => {
    const reload = reloads()
    await step(/touched nothing on it/, async () => { await notebook(admin); await renderApp('/featherbase/admin/table/Person', admin); await checkPageAge() })
    await step(/updated while they are on another tab/, () => updateIt(admin))
    await step('they come back', () => backAfter(60))
    await step('the page loads itself again', () => waitFor(() => expect(reload).toHaveBeenCalledTimes(1)))
  }, LONG)

  test('a page somebody had clicked or scrolled is left as it is, however long they were away', async ({ admin }) => {
    const reload = reloads()
    await notebook(admin); await renderApp('/featherbase/admin/table/Person', admin); await checkPageAge()
    fireEvent.wheel(document.body)
    await updateIt(admin); await backAfter(60)
    expect(await screen.findByTestId('site-updated')).toHaveTextContent(UPDATED)
    expect(reload).not.toHaveBeenCalled()
  }, LONG)

  test('a page somebody was only briefly away from offers to load again, and does not', async ({ admin }) => {
    const reload = reloads()
    await notebook(admin); await renderApp('/featherbase/admin/table/Person', admin); await checkPageAge()
    await updateIt(admin); await backAfter(29)
    expect(await screen.findByTestId('site-updated')).toHaveTextContent(UPDATED)
    expect(reload).not.toHaveBeenCalled()
  }, LONG)
})

// What a page can't know it holds counts as something to lose: the button asks, and nothing loads by itself.
describe('nothing written or chosen on an older page is lost unasked', () => {
  const put = (root: HTMLElement, html: string) => { root.insertAdjacentHTML('beforeend', html); return root.lastElementChild as HTMLElement }
  const addBox = (root: HTMLElement) => render(
    <AddBox noun="Errand" onAdd={async () => true} marks={[{ mark: '@', name: 'for', label: 'For', find: () => [{ id: 'P-1', label: 'Nila Rao' }] }]} />,
    { container: put(root, '<div></div>') },
  )
  const guard = (ask: (event: BeforeUnloadEvent) => void) => {
    window.addEventListener('beforeunload', ask)
    onTestFinished(() => window.removeEventListener('beforeunload', ask))
  }
  const HELD: Record<string, (root: HTMLElement) => unknown> = {
    'words in a box': async (root) => userEvent.type(put(root, '<textarea></textarea>'), 'Call the depot'),
    'words of a step already passed': async (root) => { const box = put(root, '<input>'); await userEvent.type(box, 'Call the depot'); box.remove() },
    'words in a box of plain text': (root) => { const box = put(root, '<div contenteditable="plaintext-only"></div>'); box.textContent = 'Call the depot'; fireEvent.input(box) },
    'a chosen file': (root) => userEvent.upload(put(root, '<input type="file">'), new File(['x'], 'plan.txt')),
    'a file dropped on it': (root) => fireEvent.drop(root, { dataTransfer: { files: [new File(['x'], 'plan.txt')] } }),
    'a tick': (root) => userEvent.click(put(root, '<input type="checkbox">')),
    'a choice from a list': (root) => userEvent.selectOptions(put(root, '<select><option>North</option><option>South</option></select>'), 'South'),
    "a choice from a list of the app's own": (root) => userEvent.click(put(root, '<div role="option">South</div>')),
    "a choice made with Enter in a picker of the app's own": (root) => fireEvent.keyDown(put(root, '<div role="combobox" tabindex="0">South</div>'), { key: 'Enter' }),
    'words in a box that adds to a list': async (root) => { addBox(root); await userEvent.type(within(root).getByRole('combobox'), 'Call the depot') },
    'somebody picked in a box that adds to a list': async (root) => {
      addBox(root)
      await userEvent.type(within(root).getByRole('combobox'), '@Nila{Enter}')
      expect([within(root).getByRole('combobox')]).toEqual([expect.objectContaining({ value: '' })])
      within(root).getByRole('button', { name: 'Remove Nila Rao' })
    },
    'a password in a box of its own': async (root) => userEvent.type(put(root, '<input type="password">'), 'made-up-pw-1'),
    'a frame, untouched': (root) => put(root, '<iframe title="Plan"></iframe>'),
  }

  /** An app that follows its address, opened before an update; `left` has what was loaded in full. */
  async function planner(admin: TestClient) {
    await notebook(admin)
    window.history.replaceState(null, '', '/planner/?page=today')
    onTestFinished(() => { delete (window as unknown as Record<string, unknown>)[SIDEBAR_ROWS_GLOBAL] })
    const page = appPage(admin)
    act(() => setSidebarRows({ followsAddress: true, sections: [{ id: 'days', items: [{ label: 'Tomorrow', address: '?page=tomorrow', icon: 'list' }] }] }))
    await checkPageAge()
    return { ...page, goOn: async () => userEvent.click(await page.sidebar.findByRole('link', { name: /Tomorrow/ }, SOON)) }
  }

  for (const [what, hold] of Object.entries(HELD))
    test(`${what}: the button asks, and neither moving nor coming back loads the page`, async ({ admin }) => {
      const reload = reloads()
      const { root, bar, goOn } = await planner(admin)
      await hold(root)
      await updateIt(admin); await backAfter(60)
      const button = await bar.findByRole('button', { name: 'Load Again' })
      await goOn()
      expect([left, window.location.search, reload.mock.calls.length]).toEqual([[], '?page=tomorrow', 0])
      await userEvent.click(button)
      expect(bar.getByRole('alertdialog', { name: 'Load the page again?' })).toBeInTheDocument()
      expect(reload).not.toHaveBeenCalled()
      await userEvent.click(within(bar.getByRole('alertdialog')).getByRole('button', { name: 'Load Again' }))
      expect(reload).toHaveBeenCalledTimes(1)
    }, LONG)

  test("with nothing to lose, the next page of an app that follows its address is the new version's", async ({ admin }) => {
    const { bar, goOn } = await planner(admin)
    await updateIt(admin); await backAfter(1)
    await bar.findByTestId('site-updated')
    await goOn()
    expect([left.map((href) => new URL(href, window.location.href).search), window.location.search]).toEqual([['?page=tomorrow'], '?page=today'])
  }, LONG)

  // #1988: one registry decides the control for a column, so what it offers an app's page is tried here, kind by kind.
  function ThisColumn({ type, to }: { type: string; to?: string }) {
    const [value, setValue] = useState<unknown>(type === 'Attach' ? '/files/plan.txt' : null)
    return <ColumnControl table="notebook.page" column={{ column_name: 'it', label: 'It', column_type: type, choices: 'North\nSouth', reference_table: to }}
      value={value} onChange={setValue} inputProps={{ 'aria-label': 'It' }} />
  }
  const box = () => screen.getByLabelText<HTMLInputElement>('It')
  /** A person is looked for by name; any other row is offered at once. The list is drawn again as its answers arrive,
   *  so the first line is taken afresh until it has been. */
  async function pickFirst(words: string, press: (line: HTMLElement) => void) {
    await userEvent.click(box())
    if (words) await userEvent.type(box(), words)
    await screen.findAllByTestId('link-option', {}, SOON)
    await waitFor(() => {
      const [line] = screen.queryAllByTestId('link-option')
      if (line) press(line)
      expect(screen.queryByTestId('link-option')).toBeNull()
      expect(box().value).toMatch(words ? /^Nila Rao/ : /./)
    }, SOON)
  }
  const byMouse = (line: HTMLElement) => { fireEvent.pointerDown(line); fireEvent.mouseDown(line) }
  const byKey = (key: string) => (line: HTMLElement) => { line.focus(); fireEvent.keyDown(line, { key }) }
  const TYPED: Record<string, string> = { Int: '3', Float: '3', Currency: '3', Percent: '3', Date: '2027-01-04', Datetime: '2027-01-04T10:00' }
  const WAYS: Record<string, { to?: string; give: () => unknown }[]> = {
    Check: [{ give: () => userEvent.click(box()) }],
    Choice: [
      { give: async () => { await userEvent.click(box()); /* the list, after the field's own options */ await userEvent.click(screen.getAllByRole('option', { name: 'South' }).at(-1)!) } },
      { give: async () => { await userEvent.click(box()); await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}') } },
    ],
    Reference: [['Person', 'Nila'], ['Role', '']].flatMap(([to, words]) => [byMouse, byKey('Enter'), byKey(' ')].map((press) => ({ to, give: () => pickFirst(words!, press) }))),
    Attach: [{ give: () => userEvent.click(screen.getByRole('button', { name: 'Clear It' })) }],
    'Attach Image': [{ give: () => userEvent.upload(document.querySelector<HTMLInputElement>('[type=file]')!, new File(['x'], 'plan.png', { type: 'image/png' })) }],
  }
  for (const type of COLUMN_TYPE_VALUES.filter((one) => columnControls.has(one)))
    test(`a value given to a column of type ${type} counts, however it is given`, async ({ admin }) => {
      await admin.post('/api/save_row', { table: 'Person', row: { full_name: 'Nila Rao', email: 'nila@people.example.test' } })
      signPageCallsAs({ storedSignIn: true })
      onTestFinished(() => signPageCallsAs({}))
      setSession(admin.token!, { row_id: 'Administrator', email: '', full_name: null })
      for (const { to, give } of WAYS[type] ?? [{ give: () => fireEvent.change(box(), { target: { value: TYPED[type] ?? 'Call the depot' } }) }]) {
        const { unmount } = render(<ThisColumn type={type} to={to} />)
        expect(mayLoseSomething()).toBe(false)
        await give()
        const counted = mayLoseSomething()
        unmount()
        expect(counted).toBe(true)
        stop(); stop = watchPageAge()
      }
    }, LONG)

  for (const [how, add] of Object.entries({
    Enter: () => userEvent.keyboard('{Enter}'),
    'a click': async () => userEvent.click(await screen.findByRole('option', { name: /Add Errand/ })),
  }))
    test(`a row added to a list with ${how} is nothing to lose`, async ({ admin }) => {
      const reload = reloads()
      const { root, bar, goOn } = await planner(admin)
      addBox(root)
      const box = within(root).getByRole('combobox')
      await userEvent.type(box, 'Call the depot')
      await add()
      await waitFor(() => expect(box).toHaveValue(''))
      await updateIt(admin); await backAfter(1)
      await userEvent.click(await bar.findByRole('button', { name: 'Load Again' }))
      expect([bar.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 1])
      await goOn()
      expect(left).toHaveLength(1)
    }, LONG)

  /** The names of the boxes page-age.ts keeps, which it does in a Set; libraries have Sets of boxes too. */
  function heldByThePage() {
    const names: string[] = [], add = Set.prototype.add
    vi.spyOn(Set.prototype, 'add').mockImplementation(function (this: Set<unknown>, one) {
      if (one instanceof HTMLInputElement && new Error().stack?.includes('page-age')) names.push(one.name)
      return add.call(this, one)
    })
    return names
  }
  const NOBODY = { user: null, token: null } as never
  const PW = 'made-up-pw-1'
  const person = (createUser: CreateUser) => createUser({ email: 'nila@people.example.test', fullName: 'Nila Rao', roles: ['System Manager'] })
  type CreateUser = (who: { email: string; fullName: string; roles: string[] }) => Promise<TestClient>
  /** Each way a password is typed in the Admin, and the page then goes on without a full load. */
  const SIGNING: Record<string, (admin: TestClient, createUser: CreateUser) => Promise<Awaited<ReturnType<typeof renderApp>>>> = {
    'signing in': async (admin, createUser) => {
      await admin.post('/api/set_password', { user: (await person(createUser)).user, password: PW })
      const page = await renderApp('/featherbase/login?next=%2Ffeatherbase%2Fadmin%2Ftable%2FPerson', NOBODY)
      await userEvent.type(await screen.findByLabelText('Email or username', {}, SOON), 'nila@people.example.test')
      await userEvent.type(screen.getByLabelText('Password'), PW)
      await userEvent.click(screen.getByRole('button', { name: 'Sign in' }))
      return page
    },
    'setting a first password': async (admin, createUser) => {
      await admin.post(`/api/people/${(await person(createUser)).user}/password_invite`, {})
      const [mail] = await sql`select body from email_sink where mail_to = 'nila@people.example.test' and subject = 'Set your password'`
      const page = await renderApp(`/featherbase/set-password?key=${/key=(\S+)/.exec(String(mail!.body))![1]}`, NOBODY)
      await userEvent.type(await screen.findByLabelText('New password', {}, SOON), PW)
      await userEvent.type(screen.getByLabelText('Confirm password'), PW)
      await userEvent.click(screen.getByRole('button', { name: 'Set password and sign in' }))
      return page
    },
    'changing a password': async (admin) => {
      const page = await renderApp('/featherbase/account/sign-in-methods', admin)
      await userEvent.click(await screen.findByTestId('account-change-password', {}, SOON))
      await userEvent.type(screen.getByTestId('change-password-new'), PW)
      await userEvent.type(screen.getByTestId('change-password-confirm'), PW)
      await userEvent.click(screen.getByTestId('change-password-submit'))
      await userEvent.click(await screen.findByTestId('change-password-close', {}, SOON))
      return page
    },
  }
  for (const [what, sign] of Object.entries(SIGNING))
    test(`${what} is nothing to lose, and nothing typed for it is held`, async ({ admin, createUser }) => {
      const reload = reloads(), held = heldByThePage()
      await notebook(admin)
      const { router } = await sign(admin, createUser as never)
      await waitFor(() => expect(document.querySelector('[type=password]')).toBeNull(), SOON)
      // An ordinary box is kept, empty here, which shows that this looks at the right place.
      const plain = put(document.body, '<input name="plain">')
      fireEvent.input(plain); plain.remove()
      expect(held).toEqual(['plain'])
      await act(() => router.navigate({ to: '/featherbase/admin/table/Person' }))
      await checkPageAge(); await updateIt(admin); await backAfter(1)
      await userEvent.click(within(await screen.findByTestId('site-updated', {}, SOON)).getByRole('button', { name: 'Load Again' }))
      expect([screen.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 1])
      await act(async () => { void router.navigate({ to: '/featherbase/admin/table/Role' }) })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(2))
    }, LONG)

  test('a comment being written is kept by the page, so nothing is asked', async ({ admin }) => {
    const reload = reloads()
    await notebook(admin)
    const person = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Person', row: { full_name: 'Nila Rao', email: 'nila@people.example.test' } })
    await renderApp(`/featherbase/admin/table/Person/row/${person.row_id}`, admin)
    await checkPageAge()
    fireEvent.click(await screen.findByRole('tab', { name: 'Activity' }, SOON))
    await commentBox()
    await userEvent.type(screen.getByTestId('comment-input'), 'Call the depot')
    await updateIt(admin); await backAfter(1)
    await userEvent.click(within(await screen.findByTestId('site-updated')).getByRole('button', { name: 'Load Again' }))
    expect([screen.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 1])
  }, LONG)

  scenario('A page with a frame', async ({ admin }, step) => {
    const reload = reloads()
    let bar!: ReturnType<typeof appPage>['bar']
    await step(/shows another page in a frame/, async () => {
      const page = await planner(admin)
      bar = page.bar
      // Inside a part of the page that keeps to itself, as a record open beside it is.
      put(page.root, '<div></div>').attachShadow({ mode: 'open' }).innerHTML = '<iframe title="Report"></iframe>'
    })
    await step(/updated while the person is on another tab/, () => updateIt(admin))
    await step('they come back', () => backAfter(60))
    await step(/as they left it/, async () => {
      expect(await bar.findByTestId('site-updated')).toHaveTextContent(UPDATED)
      expect(reload).not.toHaveBeenCalled()
    })
    await step('they choose to load it again', () => userEvent.click(bar.getByRole('button', { name: 'Load Again' })))
    await step('they are asked first', () => {
      expect(bar.getByRole('alertdialog', { name: 'Load the page again?' })).toBeInTheDocument()
      expect(reload).not.toHaveBeenCalled()
    })
  }, LONG)

  // The older ways a page can say so are not in jsdom: the tour has one.
  test('unsaved changes stop a page of the Admin from loading by itself', async ({ admin }) => {
    const reload = reloads()
    await notebook(admin)
    const { router } = await renderApp('/featherbase/admin/table/Person', admin)
    await checkPageAge()
    guard((event) => event.preventDefault())
    await updateIt(admin); await backAfter(60)
    await screen.findByTestId('site-updated')
    expect(reload).not.toHaveBeenCalled()
    await act(() => router.navigate({ to: '/featherbase/admin/table/Role' }))
    await waitFor(() => expect((router.state as { location: { pathname: string } }).location.pathname).toBe('/featherbase/admin/table/Role'))
    expect(reload).not.toHaveBeenCalled()
    // The browser asks by itself, so the page doesn't ask as well.
    await userEvent.click(notice().getByRole('button', { name: 'Load Again' }))
    expect([screen.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 1])
  }, LONG)

  test('a form of the Admin saved since, or a search, is nothing to lose', async ({ admin }) => {
    const reload = reloads()
    const { row_id } = await notebook(admin)
    const person = await admin.post<{ row_id: string }>('/api/save_row', { table: 'Person', row: { full_name: 'Nila Rao', email: 'nila@people.example.test' } })
    void row_id
    await renderApp(`/featherbase/admin/table/Person/row/${person.row_id}`, admin)
    await checkPageAge()
    await userEvent.type(await screen.findByDisplayValue('Nila Rao', undefined, SOON), ' Menon')
    await userEvent.click(screen.getByTestId('form-save'))
    await screen.findByText('Saved', undefined, SOON)
    await updateIt(admin); await backAfter(1)
    await userEvent.click(within(await screen.findByTestId('site-updated')).getByRole('button', { name: 'Load Again' }))
    expect([screen.queryByRole('alertdialog'), reload.mock.calls.length]).toEqual([null, 1])
  }, LONG)
})

describe('while the site switches over', () => {
  scenario('A record is read while the site switches over', async ({ admin }, step) => {
    const plain = window.fetch
    installDeployWait(window, document, checkPageAge)
    onTestFinished(() => { window.fetch = plain; delete (window as never as Record<symbol, unknown>)[Symbol.for('featherbase.deploy-wait')] })
    const { row_id } = await notebook(admin)
    const waiting = () => document.querySelector('featherbase-updating')?.shadowRoot?.querySelector('.pill')?.textContent
    await step(/still runs the one before/, () => sql`update installed_app set package_version = '99.0.0' where name = 'notebook'`)
    await step('a page reads a record of that app', () => renderApp(`/featherbase/admin/table/notebook.page/row/${row_id}`, admin))
    await step(/back in a moment/, () => waitFor(() => expect(waiting()).toBe('The site is being updated. Back in a moment.'), SOON))
    await step('the server runs the new version', () => sql`update installed_app set package_version = '1.0.0' where name = 'notebook'`)
    await step(/without the person asking again/, async () => {
      expect(await screen.findByDisplayValue('Lakeside delivery', undefined, SOON)).toBeInTheDocument()
      await waitFor(() => expect(waiting()).toBeUndefined())
    })
  }, LONG)
})

describe('a page that stops working says so', () => {
  const noise = () => vi.spyOn(console, 'error').mockImplementation(() => {})
  const logged = (log: ReturnType<typeof noise>) => log.mock.calls.filter(([tag]) => tag === '[page crash]').map(([, line]) => JSON.parse(String(line)))

  scenario('A page stops working', async ({ admin }, step) => {
    const log = noise(), reload = reloads()
    let row = ''
    await step(/on a record's page/, async () => { row = (await notebook(admin)).row_id })
    await step('the page fails while drawing', async () => {
      // why pretend server: a record's Table whose columns this page can't read stands for data newer than its code.
      const real = window.fetch
      vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
        const answer = await real(input, init)
        if (!String(input).includes('notebook.page:meta')) return answer
        return Response.json({ ...await answer.json(), columns: [null] })
      })
      await renderApp(`/featherbase/admin/table/notebook.page/row/${row}`, admin)
    })
    await step(/read that the page stopped working/, async () => {
      expect(await screen.findByText('This page stopped working', undefined, SOON)).toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Load Again' }))
      expect(reload).toHaveBeenCalledTimes(1)
    })
    await step(/the site's log says what failed/, async () => {
      await waitFor(() => expect(logged(log)).toHaveLength(1))
      expect(logged(log)[0]).toMatchObject({ what: expect.stringMatching(/^Cannot read properties of null/), page: '/featherbase/admin/table/$table/row/$name' })
      expect(JSON.stringify(logged(log))).not.toMatch(new RegExp(`Lakeside|${row}`))
    })
  }, LONG)

  scenario("An app's page stops working", async ({ admin }, step) => {
    const log = noise()
    let page!: ReturnType<typeof appPage>
    await step('a person has an app open', async () => {
      await discoverPackages([PLANNER_APP]); await admin.post('/api/install_app', { name: 'planner' })
      page = appPage(admin); await switcherButton(page.sidebar, SOON)
    })
    await step(/goes blank/, () => act(async () => {
      page.root.replaceChildren()
      window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('x is not a function') }))
    }))
    await step(/read that the page stopped working/, async () => {
      expect(await page.bar.findByText(/^This page stopped working/)).toBeInTheDocument()
      expect(page.bar.getByRole('button', { name: 'Load Again' })).toBeInTheDocument()
      await waitFor(() => expect(logged(log)).toMatchObject([{ page: '/planner/' }]))
    })
  }, LONG)

  test("an app's page that goes on after an error is left alone", async ({ admin }) => {
    const page = appPage(admin)
    await switcherButton(page.sidebar, SOON)
    await act(async () => { window.dispatchEvent(new ErrorEvent('error', { error: new TypeError('x is not a function') })); await new Promise((r) => setTimeout(r, 700)) })
    expect(page.bar.queryByText(/stopped working/)).toBeNull()
  }, LONG)

  test('a page that goes on failing is told of once, and a long report is cut', async () => {
    const sent = vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({}))
    for (let n = 0; n < 50; n++) reportCrash(Object.assign(new Error('x'.repeat(9000)), { stack: 'y'.repeat(90_000) }), '/errands/')
    expect(sent).toHaveBeenCalledTimes(1)
    expect(JSON.parse(String(sent.mock.calls[0]![1]!.body))).toEqual({ message: 'x'.repeat(500), stack: 'y'.repeat(4000), page: '/errands/' })
  })

  test("every kind of page of the Admin's is one the log knows", async ({ admin }) => {
    const { router } = await renderApp('/featherbase/admin/table/Person', admin)
    const words = Object.keys((router as unknown as { routesByPath: object }).routesByPath).flatMap((kind) => kind.split('/')).filter(Boolean)
    expect(words.length).toBeGreaterThan(50)
    expect([...new Set(words)].filter((word) => !PAGE_WORDS.has(word))).toEqual([])
  })

  scenario("An app with an icon the page doesn't know", async ({ admin }, step) => {
    await step(/from before an icon was added/, async () => {
      await discoverPackages([ERRANDS]); await admin.post('/api/install_app', { name: 'errands' })
      // why pretend server: the server and this page know the same icons; only one from after an update does not.
      const real = window.fetch
      vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
        const answer = await real(input, init)
        if (!String(input).startsWith('/api/app_catalog')) return answer
        return Response.json((await answer.json() as object[]).map((app) => ({ ...app, icon: 'hot-air-balloon' })))
      })
    })
    let menu!: HTMLElement
    await step(/listed in the app switcher/, async () => {
      await renderApp('/featherbase/admin/table/Person', admin);
      ({ menu } = await openSwitcher(screen, SOON))
    })
    await step(/with a plain icon/, async () => {
      const listed = await waitFor(() => { const item = menu.querySelector('[data-title="Errands"]'); expect(item).toBeInTheDocument(); return item! }, SOON)
      expect(listed.querySelector('svg.lucide-list')).toBeInTheDocument()
    })
  }, LONG)
})
