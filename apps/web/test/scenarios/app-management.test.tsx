// app-management's scenarios (#1070): the Apps page as a System Manager uses
// it, the real Admin in jsdom against the in-process server and its real app
// library. Each test is one fenced scenario of
// openspec/specs/app-management/spec.md, step by step.
//
// An unbuilt app is a disposable checkout holding copies of Tickets and
// Dash without their built files; preparing it runs Tickets' real build.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { cleanup, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, vi } from 'vitest'
import { appLibraryCatalog, discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { sql } from 'server/src/db'
import { withNamedVariable } from 'server/src/env'
import { scenarioFor } from 'server/test/scenario'
import { appFolder, install as installMadeUp, link, save, switchOff, table, text } from 'server/test/app-removal-world'
import { holdResponses } from '../held-requests'
import { test, expect, renderApp, renderSession, onScreen, screenSession } from '../pg-test'

type Client = Parameters<typeof renderApp>[1]
type Rendered = Awaited<ReturnType<typeof renderApp>>
type App = { name: string; title: string; version: string; platformVersion: string; installed: boolean
  preparation: { state: string }; secrets: { name: string; optional: boolean; present: boolean }[] }
const scenario = scenarioFor(test, 'app-management')
const REPO = resolve('../..')
const TICKETS = join(REPO, 'example-apps/tickets')
// A made-up client app named dash: two settings and a required secret (test-apps/fixtures).
const DASH = join(REPO, 'test-apps/fixtures/client-dash-stand-in')
const APPS = '/featherbase/admin/apps'
const LONG = { timeout: 15_000 }
const pathOf = (r: Rendered) => (r.router as unknown as { state: { location: { pathname: string; href: string } } }).state.location

const catalog = async (admin: Client) => (await admin.get<{ catalog: App[] }>('/api/apps')).catalog
async function app(admin: Client, name = 'tickets') {
  const found = (await catalog(admin)).find((a) => a.name === name)
  expect(found, `${name} must be available from a real trusted package`).toBeDefined()
  return found!
}

/** The library as the server boots it, nothing installed in memory beyond this sandbox. */
async function library(paths: string[] = [], repository?: string | null) {
  await (repository === undefined ? discoverAppLibrary(paths) : discoverAppLibrary(paths, repository))
  await loadInstalledApps()
}

let scratch: string | null = null
/** A checkout with Tickets and Dash as source only; `broken` damages Tickets' compiler configuration. */
async function sourceCheckout(broken = false) {
  // Inside the test folder: the server imports the built app from it, and
  // the test runner loads modules only from inside the checkout.
  scratch = await mkdtemp(resolve('test/.app-management-'))
  await mkdir(join(scratch, '.git'))
  // The client app arrives as source: its built server module is left out.
  for (const [from, to] of [[TICKETS, 'example-apps/tickets'], [DASH, 'client-apps/acme/dash']] as const)
    await cp(from, join(scratch, to), { recursive: true, preserveTimestamps: true,
      filter: (f) => !['node_modules', 'dist', 'coverage', 'server.mjs'].includes(basename(f)) })
  // The workspace packages Tickets reads, beside it as in the checkout (only read).
  await symlink(join(REPO, 'packages'), join(scratch, 'packages'), 'dir')
  // Tickets' installed dependencies, copied: a build that reinstalls them must
  // never reach the checkout's own through a link.
  await cp(join(TICKETS, 'node_modules'), join(scratch, 'example-apps/tickets/node_modules'),
    { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
  // A damaged app: its declarations are untouched, but the compiler
  // configuration its build needs is gone. (Removing the file would let the
  // compiler find the web app's own, above this folder.)
  if (broken) await writeFile(join(scratch, 'example-apps/tickets/tsconfig.json'), JSON.stringify({ extends: './missing-tsconfig.json' }))
  await library([], scratch)
}

async function resetLibrary() {
  cleanup()
  await library()
  if (scratch) await rm(scratch, { recursive: true, force: true })
  scratch = null
}

const nav = () => screen.getByRole('navigation', { name: 'Available apps' })
const details = (title = 'Tickets') => screen.getByRole('region', { name: `${title} details` })
/** The app's details read this, waiting as long as an install may take. */
const detailsContain = (text: string, title = 'Tickets', timeout = LONG.timeout) =>
  screenSession({ timeout }).within(`[aria-label="${title} details"]`, (app) => app.assertText(text))

async function openApps(admin: Client) {
  const view = await renderApp(APPS, admin)
  await screen.findByRole('navigation', { name: 'Available apps' }, LONG)
  return view
}

async function inspect(admin: Client, name: 'tickets' | 'dash' = 'tickets') {
  if (!screen.queryByRole('navigation', { name: 'Available apps' })) await openApps(admin)
  await userEvent.click(within(nav()).getByRole('button', { name: name === 'tickets' ? /Tickets/ : /Dash/ }))
}

/** Click the install button and keep the server's answer to it. */
async function chooseInstall(admin: Client) {
  await inspect(admin)
  const real = globalThis.fetch
  const answer = new Promise<Response>((resolve) => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const res = await real(input, init)
      const url = String(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
      if (init?.method === 'POST' && ['/api/apps/prepare-install', '/api/install_app'].some((p) => url.endsWith(p))) resolve(res.clone())
      return res
    })
  })
  await userEvent.click(within(details()).getByRole('button', { name: /^(Prepare and install|Install app)$/ }))
  // Wrapped: an async function returning the promise itself would wait for it.
  return { answer }
}

async function finishInstall(admin: Client, { answer }: { answer: Promise<Response> }) {
  const res = await answer
  expect(res.status, await res.clone().text()).toBe(201)
  await detailsContain('Installed on this instance', 'Tickets', 120_000)
  expect((await app(admin)).installed).toBe(true)
}

/** Follow the details' "Configure settings" link: the App Setting list, filtered to the app. A plain
 *  link leaves the page in a browser, so jsdom opens its address afresh. */
async function openSettings(admin: Client, title: string) {
  const href = within(details(title)).getByRole('link', { name: 'Configure settings' }).getAttribute('href')!
  const url = new URL(href, 'http://localhost')
  expect(decodeURIComponent(url.pathname)).toBe('/featherbase/admin/table/app-setting')
  expect(url.search).not.toBe('')
  cleanup()
  const view = await renderApp(url.pathname + url.search, admin)
  await screen.findByTestId('list-view', {}, LONG)
  expect(pathOf(view).pathname).toBe('/featherbase/admin/table/app-setting')
}

async function noInstalledApps(admin: Client) {
  expect((await admin.get<{ installed: unknown[] }>('/api/apps')).installed).toEqual([])
  const tables = await sql`select table_name from information_schema.tables
    where table_schema = 'featherbase' and (table_name like 'tickets.%' or table_name like 'dash.%')`
  expect(tables).toHaveLength(0)
}

async function installDash(admin: Client) {
  await library([DASH])
  if (!(await app(admin, 'dash')).installed) await admin.post('/api/install_app', { name: 'dash' })
}

describe('app-management', () => {
  scenario('An available app is not installed until chosen', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager on an instance with no installed apps', async () => {
        await library()
        await noInstalledApps(admin)
      })
      await step('Tickets is available on the server', () => app(admin))
      await step('the user inspects Tickets', () => inspect(admin))
      await step('the user sees its version, required platform version, additions, permissions and setup requirements', async () => {
        const tickets = await app(admin)
        for (const text of [tickets.version, tickets.platformVersion, 'What it adds', 'Permissions', 'Instance setup']) await detailsContain(text)
      })
      await step('Tickets is identified as not installed', async () => {
        expect((await app(admin)).installed).toBe(false)
        await detailsContain('Not installed')
      })
    } finally { await resetLibrary() }
  })

  scenario('A client app can be inspected without being installed', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager on an instance with no installed apps', async () => {
        await library()
        await noInstalledApps(admin)
      })
      await step('the checkout includes Tickets and the client app Dash, both unbuilt', () => sourceCheckout())
      await step('the user inspects the available apps', () => openApps(admin))
      await step('both Tickets and Dash can be inspected', async () => {
        await inspect(admin)
        await detailsContain('Tickets')
        await inspect(admin, 'dash')
        await detailsContain('Dash', 'Dash')
      })
      await step('the user can tell that each app needs preparation before installation', async () => {
        for (const name of [/Tickets/, /Dash/]) expect(within(nav()).getByRole('button', { name })).toHaveTextContent(/Needs preparation/)
        for (const a of await catalog(admin)) if (['tickets', 'dash'].includes(a.name)) expect(a.preparation.state).toBe('needed')
      })
      await step('neither app is installed automatically', () => noInstalledApps(admin))
      await step('test fixtures are not offered as user apps', async () => {
        const names = (await catalog(admin)).map((a) => a.name)
        const fixtures = readdirSync(join(REPO, 'test-apps'), { withFileTypes: true }).filter((e) => e.isDirectory()).flatMap((e) => {
          const manifest = join(REPO, 'test-apps', e.name, 'featherbase.json')
          return existsSync(manifest) ? [JSON.parse(readFileSync(manifest, 'utf8')).name as string] : []
        })
        expect(fixtures.length).toBeGreaterThan(0)
        for (const fixture of fixtures) expect(names, `test fixture ${fixture} must not be offered`).not.toContain(fixture)
      })
    } finally { await resetLibrary() }
  })

  scenario('Choosing an app reveals its details', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager viewing the available app list', async () => {
        await library()
        await openApps(admin)
      })
      await step('the user chooses Tickets from the list', () => inspect(admin))
      await step("Tickets' declarations and installation state are shown alongside the list", async () => {
        expect(nav()).toBeInTheDocument()
        await detailsContain('What it adds')
        await detailsContain((await app(admin)).installed ? 'Installed' : 'Not installed')
      })
      await step('the applicable preparation or installation action is clear', () =>
        expect(within(details()).getByRole('button', { name: /^(Prepare and install|Install app)$/ })).toBeInTheDocument())
    } finally { await resetLibrary() }
  })

  scenario('No additional apps are available', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager on an instance with no available apps', () => library([], null))
      await step('the user inspects the available apps', () => renderApp(APPS, admin))
      await step('the user is told how an operator makes a trusted app available', async () => {
        expect(await screen.findByText(/No apps available/, {}, LONG)).toBeInTheDocument()
        expect(screen.getByText(/operator to supply a trusted app on this server/)).toBeInTheDocument()
      })
    } finally { await resetLibrary() }
  })

  scenario('An app is installed by choice', async ({ admin }, step) => {
    let answer!: { answer: Promise<Response> }
    try {
      await step('the user is a System Manager on an instance with no installed apps', async () => {
        await library([TICKETS])
        await noInstalledApps(admin)
      })
      await step('Tickets is available on the server', () => app(admin))
      await step('the user chooses to install Tickets', async () => {
        await openApps(admin)
        answer = await chooseInstall(admin)
      })
      await step('Tickets is identified as installed', () => finishInstall(admin, answer))
      await step('the user can reach its instance configuration', async () => {
        expect(within(details()).getByRole('link', { name: 'Configure role mappings' })).toBeInTheDocument()
        await openSettings(admin, 'Tickets')
      })
    } finally { await resetLibrary() }
  }, 60_000)

  scenario('A source-only app is prepared by explicit choice', async ({ admin }, step) => {
    let answer!: { answer: Promise<Response> }
    try {
      await step('the user is a System Manager viewing an unbuilt Tickets app', async () => {
        await sourceCheckout()
        await openApps(admin)
        await inspect(admin)
      })
      await step('the user explicitly chooses to prepare and install Tickets', async () => {
        answer = await chooseInstall(admin)
      })
      await step('preparation progress is shown and Tickets is installed only after preparation succeeds', async () => {
        expect(screen.getAllByRole('status').some((s) => s.textContent?.includes('Preparing the app'))).toBe(true)
        // Read in this process: the test's requests to the server run one at a time.
        const building = await waitFor(async () => {
          const tickets = (await appLibraryCatalog()).find((a) => a.name === 'tickets')!
          expect(tickets.preparation.state).toBe('preparing')
          return tickets
        }, LONG)
        expect(building.installed, 'the app must not be installed while its build is running').toBe(false)
        await finishInstall(admin, answer)
        expect((await app(admin)).preparation.state).toBe('ready')
      })
    } finally { await resetLibrary() }
  }, 180_000)

  scenario('Failed preparation leaves an app uninstalled', async ({ admin }, step) => {
    let answer!: { answer: Promise<Response> }
    try {
      await step('the user is a System Manager viewing a Tickets app that cannot be built', async () => {
        await sourceCheckout(true)
        await openApps(admin)
        await inspect(admin)
      })
      await step('the user explicitly chooses to prepare and install Tickets', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        answer = await chooseInstall(admin)
      })
      await step('Tickets remains uninstalled and the failure explains what to do next', async () => {
        expect((await answer.answer).status).toBeGreaterThanOrEqual(400)
        const tickets = await app(admin)
        expect(tickets.installed).toBe(false)
        expect(tickets.preparation.state).toBe('failed')
        await detailsContain('Ask the operator')
        await detailsContain('Not installed')
      })
    } finally { await resetLibrary() }
  }, 180_000)

  scenario('A colleague cannot install an app', async ({ admin, createUser }, step) => {
    let colleague!: Client
    let refused = 0
    try {
      await step('the user is a colleague without System Manager access', async () => {
        await library([TICKETS])
        colleague = await createUser({ roles: [] })
      })
      await step('Tickets is available on the server', () => app(admin))
      await step('the user tries to install Tickets', async () => {
        refused = (await colleague.fetch('/api/install_app', { method: 'POST', body: JSON.stringify({ name: 'tickets' }) })).status
      })
      await step('the user is refused', () => expect(refused).toBe(403))
      await step('Tickets remains uninstalled', async () => expect((await app(admin)).installed).toBe(false))
    } finally { await resetLibrary() }
  })

  scenario('A setting managed by the instance file remains locked', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager with Dash installed', () => installDash(admin))
      await step('its linked tables setting is file-managed while its report account is editable', async () => {
        await admin.post('/api/instance-settings/apply', { file: { settings: { 'App Setting': [{ row_id: 'dash.linked_tables', value: '[]' }] } } })
        await admin.post('/api/save_row', { table: 'App Setting', row: { row_id: 'dash.embed_service_account', value: 'initial-account' } })
      })
      await step('the user configures Dash', async () => {
        await openApps(admin)
        await inspect(admin, 'dash')
        await openSettings(admin, 'Dash')
      })
      await step('the user can change the report account', async () => {
        cleanup()
        await renderApp('/featherbase/admin/table/app-setting/row/dash.embed_service_account', admin)
        await screenSession(LONG).assertValue('Value', 'initial-account')
        // Editable: the DSL has no verb for a field being enabled.
        expect(screen.getByLabelText('Value')).toBeEnabled()
        await onScreen().fillIn('Value', 'acceptance-account').clickButton('Save')
        await waitFor(async () =>
          expect((await admin.get<{ value: string }>('/api/table/App Setting/dash.embed_service_account')).value).toBe('acceptance-account'), LONG)
      })
      await step('the linked tables setting is locked with an explanation', async () => {
        cleanup()
        await renderApp('/featherbase/admin/table/app-setting/row/dash.linked_tables', admin)
        const value = await screen.findByLabelText('Value', {}, LONG) as HTMLInputElement
        await waitFor(() => expect(value.disabled || value.readOnly).toBe(true))
        expect(await screen.findAllByText(/site file/)).not.toHaveLength(0)
      })
      await step("the app's packaged declaration is not editable", async () => {
        cleanup()
        await openApps(admin)
        await inspect(admin, 'dash')
        await detailsContain('packaged declarations are read-only', 'Dash')
        expect(details('Dash').querySelectorAll('input,textarea')).toHaveLength(0)
      })
    } finally { await resetLibrary() }
  }, 60_000)

  scenario('A required secret has not been supplied', async ({ admin }, step) => {
    try {
      await withNamedVariable('MOTHERDUCK_TOKEN', undefined, async () => {
        await step('the user is a System Manager with Dash installed', () => installDash(admin))
        await step('its required warehouse secret has not been supplied by the operator', async () => {
          expect((await app(admin, 'dash')).secrets.find((s) => s.name === 'MOTHERDUCK_TOKEN')?.present).toBe(false)
        })
        await step("the user inspects Dash's setup", () => inspect(admin, 'dash'))
        await step("the user sees the secret's name and that it is missing", async () => {
          expect((await app(admin, 'dash')).secrets.find((s) => s.name === 'MOTHERDUCK_TOKEN'))
            .toEqual({ name: 'MOTHERDUCK_TOKEN', optional: false, present: false })
          await detailsContain('MOTHERDUCK_TOKEN', 'Dash')
          await detailsContain('Missing', 'Dash')
        })
        await step('the user is directed to supply it through the host environment', () => detailsContain('host environment', 'Dash'))
        await step('no secret value is returned to the browser', async () => {
          for (const a of await catalog(admin))
            for (const secret of a.secrets) expect(Object.keys(secret).sort()).toEqual(['name', 'optional', 'present'])
        })
      })
    } finally { await resetLibrary() }
  }, 60_000)

  // #1765: removing a switched-off app, with made-up apps (server/test/app-removal-world.ts).
  const SHELF = 'storeroom.shelf'
  const REMOVE = `${APPS}/storeroom/remove`
  async function storeroom(admin: Client, rows: string[]) {
    await installMadeUp(admin, [await appFolder('storeroom', [table(SHELF)], { title: 'Storeroom' })], 'storeroom')
    for (const title of rows) await save(admin, SHELF, { title })
  }

  scenario('A switched-off app is removed with its data', async ({ admin }, step) => {
    try {
      await step('the user is a System Manager with an app that is switched off', () => storeroom(admin, []))
      await step('its Table holds two rows', async () => {
        for (const title of ['Bolts', 'Nuts']) await save(admin, SHELF, { title })
        await switchOff(admin, 'storeroom')
      })
      await step('the user chooses Remove App on the Apps page', async () => {
        const { session } = await renderSession(`${APPS}?app=storeroom`, admin)
        await session.clickLink('Remove App')
      })
      await step('the page says two rows are deleted for good, and lists what goes and what stays', () =>
        onScreen().assertText('This deletes 2 rows for good.').assertText('What Goes').assertText('What Stays'))
      await step("the user types the app's name and confirms", () =>
        onScreen().fillIn('Type storeroom to confirm', 'storeroom').clickButton('Remove Storeroom And Its Data'))
      await step('the Apps page says the app was removed', () => onScreen().assertText('Storeroom was removed, with its data.'))
      await step('the app is no longer shown as installed', async () => {
        await detailsContain('Not installed', 'Storeroom')
        expect((await app(admin, 'storeroom')).installed).toBe(false)
      })
    } finally { await resetLibrary() }
  }, 60_000)

  scenario('Something stands in the way', async ({ admin }, step) => {
    try {
      await step('another app links to a Table of an app that is switched off', async () => {
        await installMadeUp(admin, [await appFolder('storeroom', [table(SHELF)], { title: 'Storeroom' }),
          await appFolder('visits', [table('visits.visit', [text('title'), link('shelf', SHELF)])])], 'storeroom', 'visits')
        await switchOff(admin, 'storeroom')
      })
      await step('the user opens the page to remove that app', () => renderApp(REMOVE, admin))
      await step('the page names the link that stands in the way', () =>
        onScreen().assertText("Storeroom can't be removed yet").assertText('visits.visit.shelf (the app visits) links to storeroom.shelf. Remove that link first'))
      await step('the Table it is in is a link that opens it', () =>
        expect(screen.getByRole('link', { name: 'visits.visit' }).getAttribute('href')).toBe('/featherbase/admin/table/visits.visit'))
      await step('there is no way to confirm the removal', () =>
        onScreen().refuteText('to confirm').refuteText('And Its Data'))
    } finally { await resetLibrary() }
  }, 60_000)

  scenario('Something changed since the page was read', async ({ admin }, step) => {
    try {
      await step('the user has read what removing a switched-off app does', async () => {
        await storeroom(admin, ['Bolts', 'Nuts'])
        await switchOff(admin, 'storeroom')
        const { session } = await renderSession(REMOVE, admin)
        await session.assertText('This deletes 2 rows for good.')
      })
      await step('one more row was added since', async () => {
        await admin.post('/api/set_app_enabled', { name: 'storeroom', enabled: true })
        await save(admin, SHELF, { title: 'Screws' })
        await switchOff(admin, 'storeroom')
      })
      await step("the user types the app's name and confirms", () =>
        onScreen().fillIn('Type storeroom to confirm', 'storeroom').clickButton('Remove Storeroom And Its Data'))
      await step('nothing is removed', async () => {
        await onScreen().assertText('so nothing was removed')
        expect((await app(admin, 'storeroom')).installed).toBe(true)
      })
      await step('the page says something changed, shows the new number of rows and asks for the name again', async () => {
        await onScreen().assertText('Something changed since this page was read').assertText('This deletes 3 rows for good.')
          .assertValue('Type storeroom to confirm', '')
        // No verb for a button that can't be pressed.
        expect(screen.getByRole('button', { name: 'Remove Storeroom And Its Data' })).toBeDisabled()
      })
    } finally { await resetLibrary() }
  }, 60_000)

  scenario('The user leaves while the app is being removed', async ({ admin }, step) => {
    try {
      let held!: ReturnType<typeof holdResponses>
      await step('the user has confirmed the removal of an app and it is not finished', async () => {
        await storeroom(admin, ['Bolts'])
        await switchOff(admin, 'storeroom')
        await renderSession(REMOVE, admin)
        await userEvent.type(await screen.findByRole('textbox', { name: 'Type storeroom to confirm' }, { timeout: 15_000 }), 'storeroom')
        held = holdResponses('/api/remove_app')
        await userEvent.click(screen.getByRole('button', { name: 'Remove Storeroom And Its Data' }))
        await held.asked
      })
      await step('the user has gone to another page', async () => {
        await userEvent.click(screen.getByTestId('all-tables-link'))
        await screen.findByTestId('all-tables-page', {}, LONG)
      })
      await step('the removal finishes', () => held.release())
      await step('the user is told that the app was removed', () => onScreen().assertText('Storeroom was removed, with its data.'))
      await step('the user is still on the page they went to', () =>
        expect(screen.getByTestId('all-tables-page')).toBeInTheDocument())
    } finally { await resetLibrary() }
  }, 60_000)

  scenario("An app that is on can't be removed from the page", async ({ admin }, step) => {
    try {
      await step('the user is a System Manager with an app that is switched on', () => storeroom(admin, []))
      await step('the user opens the page to remove that app', () => renderApp(REMOVE, admin))
      await step('the user is told to switch it off first, with a way back to the Apps page', async () => {
        await onScreen().assertText('App storeroom is switched on. Switch it off first, then remove it').clickLink('Back To Apps')
        await detailsContain('Enabled', 'Storeroom')
      })
    } finally { await resetLibrary() }
  }, 60_000)
})
