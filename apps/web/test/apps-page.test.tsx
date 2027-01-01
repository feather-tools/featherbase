import { useState } from 'react'
import { tableSlug } from 'shared'
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { onTestFinished, vi } from 'vitest'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { overrideVariable, withNamedVariable } from 'server/src/env'
import { setSession } from '../src/lib/api'
import { Apps } from '../src/pages/Apps'
import { test, committedTest, expect, renderApp } from './pg-test'
import { holdResponses } from './held-requests'
import { appChoices } from './app-switcher'

// A made-up client app named dash: two settings and a required secret (#1570).
const CLIENT_APP = resolve('../..', 'test-apps/fixtures/client-dash-stand-in')

function renderApps(admin: { token?: string | null; user?: string | null }) {
  setSession(admin.token!, { row_id: admin.user!, email: null, full_name: null })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  function Page() {
    const [chosen, choose] = useState<string>()
    return <Apps chosen={chosen} onChoose={choose} />
  }
  render(<QueryClientProvider client={client}><Page /></QueryClientProvider>)
  return client
}

test('the real catalog offers example and client apps, keeps the list alongside selected declarations, and excludes fixtures', async ({ admin }) => {
  await discoverAppLibrary([CLIENT_APP])
  renderApps(admin)
  const list = await screen.findByRole('navigation', { name: 'Available apps' })
  // Whichever clients' apps this checkout holds, the list has the client app and the example app, in name order.
  const offered = within(list).getAllByRole('button').map(button => button.textContent ?? '')
  expect(offered.filter(name => /Dash|Tickets/.test(name))).toEqual([expect.stringMatching(/Dash/), expect.stringMatching(/Tickets/)])
  expect(offered.filter(name => /proof|stand-in|Other/i.test(name))).toEqual([])
  const ticketsChoice = within(list).getByRole('button', { name: /Tickets/ })
  expect(ticketsChoice).toHaveTextContent('Not installed · Needs preparation')
  await userEvent.click(ticketsChoice)
  const details = screen.getByRole('region', { name: 'Tickets details' })
  expect(details).toHaveTextContent('tickets.ticket')
  expect(details).toHaveTextContent(/Version .+Requires platform 2026-10/)
  expect(within(details).getByRole('region', { name: 'What it adds' })).toHaveTextContent('Private request')
  expect(within(details).getByRole('region', { name: 'Permissions' })).toHaveTextContent('read, edit, create, delete')
  expect(within(details).getByRole('region', { name: 'Permissions' })).toHaveTextContent('Tickets Support')
  expect(within(details).getByRole('button', { name: 'Prepare and install' })).toBeEnabled()
  expect(within(details).queryByRole('textbox')).not.toBeInTheDocument()
  expect(within(details).queryByRole('link', { name: 'Configure settings' })).not.toBeInTheDocument()
  await userEvent.click(within(list).getByRole('button', { name: /Dash/ }))
  expect(screen.getByRole('region', { name: 'Dash details' })).toHaveTextContent('embed_service_account')
  expect(list).toBeInTheDocument()
  expect(await admin.get('/api/apps')).toMatchObject({ installed: [] })
})

test('secret requirements show names and presence, never the host value', async ({ admin }) => {
  await discoverAppLibrary([CLIENT_APP])
  await withNamedVariable('MOTHERDUCK_TOKEN', undefined, async () => {
    const client = renderApps(admin)
    await userEvent.click(await screen.findByRole('button', { name: /Dash/ }))
    const secret = () => screen.getByText('MOTHERDUCK_TOKEN').closest('li')!
    expect(secret()).toHaveTextContent('Required · Missing')
    expect(screen.getByRole('region', { name: 'Dash details' })).toHaveTextContent('host environment')
    await withNamedVariable('MOTHERDUCK_TOKEN', 'apps-page-private-test-value', async () => {
      await client.invalidateQueries({ queryKey: ['apps'] })
      await waitFor(() => expect(secret()).toHaveTextContent('Required · Present'))
      expect(document.body).not.toHaveTextContent('apps-page-private-test-value')
      expect(JSON.stringify(await admin.get('/api/apps'))).not.toContain('apps-page-private-test-value')
    })
  })
})

// Before an install, a manager sees which outside data an app will read and from where (#1570:
// this was shown only by a real client's app; a made-up app that declares a dataset shows it).
test("an app's details name each dataset it declares and the data source it needs", async ({ admin }) => {
  await discoverAppLibrary([resolve('../..', 'test-apps/fixtures/dataset-proof')])
  renderApps(admin)
  await userEvent.click(await screen.findByRole('button', { name: /Dataset proof/ }))
  const adds = within(screen.getByRole('region', { name: 'Dataset proof details' })).getByRole('region', { name: 'What it adds' })
  expect(within(adds).getByText('Datasets and required data sources').nextElementSibling).toHaveTextContent('sales (source: datasetproof-warehouse)')
})

test('an empty server catalog tells the operator how to make a trusted app available', async ({ admin }) => {
  await discoverAppLibrary([], null)
  try {
    renderApps(admin)
    expect(await screen.findByRole('heading', { name: 'No apps available' })).toBeInTheDocument()
    expect(screen.getByText(/Ask the operator to supply a trusted app on this server/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Prepare and install' })).not.toBeInTheDocument()
  } finally {
    cleanup()
    await discoverAppLibrary([])
  }
})

// Exercise the real trusted-source build and install endpoint, with a tiny
// disposable app instead of building a real app's client in every test run.
async function withSource(build: string, run: () => Promise<void>, manifestChanges: Record<string, unknown> = {}) {
  const root = await mkdtemp(resolve('test/.apps-page-'))
  try {
    await mkdir(resolve(root, '.git'))
    const source = resolve(root, 'example-apps/other')
    await cp(resolve('../..', 'test-apps/other'), source, { recursive: true })
    const file = resolve(source, 'featherbase.json')
    const manifest = JSON.parse(await readFile(file, 'utf8'))
    await writeFile(file, JSON.stringify({ ...manifest, server: 'built.mjs', ...manifestChanges }))
    await writeFile(resolve(source, 'package.json'), JSON.stringify({ name: 'apps-page-source', type: 'module', scripts: { build } }))
    await discoverAppLibrary([], root)
    await run()
  } finally {
    cleanup()
    await discoverAppLibrary([])
    await loadInstalledApps()
    await rm(root, { recursive: true, force: true })
  }
}

test('explicit preparation shows progress, installs only after building, and offers generic instance configuration', async ({ admin }) => {
  await withSource(`node -e "setTimeout(() => require('fs').copyFileSync('server.mjs', 'built.mjs'), 100)"`, async () => {
    await renderApp('/featherbase/admin/apps', admin)
    expect(await appChoices(screen)).not.toContain('Other tasks')
    const prepare = await screen.findByRole('button', { name: 'Prepare and install' })
    expect(screen.getByRole('region', { name: 'Other tasks details' })).toHaveTextContent('This app grants access to the All role.')
    await userEvent.click(prepare)
    expect(await screen.findByRole('button', { name: 'Preparing and installing…' })).toBeDisabled()
    expect(screen.getByText(/Preparing the app, then installing/)).toBeInTheDocument()
    const settings = await screen.findByRole('link', { name: 'Configure settings' }, { timeout: 15000 })
    const roles = screen.getByRole('link', { name: 'Configure role mappings' })
    for (const [link, table] of [[settings, 'App Setting'], [roles, 'App Role Binding']] as const) {
      const url = new URL(link.getAttribute('href')!, 'http://test')
      expect(decodeURIComponent(url.pathname)).toBe(`/featherbase/admin/table/${tableSlug(table)}`)
      expect(JSON.parse(url.searchParams.get('filters')!)).toEqual([['app', '=', 'other']])
    }
    expect(screen.getByRole('region', { name: 'Other tasks details' })).toHaveTextContent('Installed on this instance.')
    expect(screen.queryByRole('button', { name: 'Prepare and install' })).not.toBeInTheDocument()
    expect(await admin.get('/api/apps')).toMatchObject({ catalog: [expect.objectContaining({ name: 'other', installed: true })] })
    await waitFor(async () => expect(await appChoices(screen)).toContain('Other tasks'))
  })
}, 30000)

test('an issue reference in a release note links to that issue in the repository', async ({ admin }) => {
  const host = { RAILWAY_GIT_COMMIT_SHA: 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0', RAILWAY_GIT_REPO_OWNER: 'example-owner', RAILWAY_GIT_REPO_NAME: 'featherbase' } as const
  for (const [name, value] of Object.entries(host)) overrideVariable(name as keyof typeof host, value)
  try {
    await withSource('true', async () => {
      renderApps(admin)
      const details = await screen.findByRole('region', { name: 'Other tasks details' })
      const notes = within(details).getByRole('region', { name: "What's new" })
      expect(within(notes).getByRole('link', { name: '#563' })).toHaveAttribute('href', 'https://github.com/example-owner/featherbase/issues/563')
    }, { releaseNotes: [{ version: '0.0.1', changes: ['Labels print by roll (#563)'] }] })
  } finally {
    for (const name of Object.keys(host)) overrideVariable(name as keyof typeof host, undefined)
  }
})

test("an app's declarations read in words: a grant on every column, its role mappings, and release notes kept as written", async ({ admin }) => {
  // A build that names its commit but no repository.
  overrideVariable('RAILWAY_GIT_COMMIT_SHA', 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0')
  onTestFinished(() => overrideVariable('RAILWAY_GIT_COMMIT_SHA', undefined))
  await withSource('true', async () => {
    renderApps(admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    const permissions = within(details).getByRole('region', { name: 'Permissions' })
    expect(permissions).toHaveTextContent('read (every column)')
    // Only All draws the warning: an app granting its own role alone does not.
    expect(details).not.toHaveTextContent('This app grants access to the All role.')
    expect(details).toHaveTextContent('Default mapping: Other Worker → Other Lead')
    // No repository is known for this build, so an issue number stays text.
    const notes = within(details).getByRole('region', { name: "What's new" })
    expect(notes).toHaveTextContent('Labels print by roll (#563)')
    expect(within(notes).queryByRole('link')).not.toBeInTheDocument()
  }, {
    roles: ['Other Worker'],
    roleDefaults: { 'Other Worker': ['Other Lead'] },
    permissions: [{ table: 'other.task', role: 'Other Worker', operations: { read: '*' } }],
    releaseNotes: [{ version: '0.0.1', changes: ['Labels print by roll (#563)'] }],
  })
})

test('an app list the network could not load says so, and Try again loads it', async ({ admin }) => {
  await discoverAppLibrary([])
  let down = true
  const real = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (down && path === '/api/apps') throw new TypeError('Failed to fetch')
    return real(input, init)
  })
  renderApps(admin)
  expect(await screen.findByText(/Available apps could not be loaded/)).toBeInTheDocument()
  down = false
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('navigation', { name: 'Available apps' })).toBeInTheDocument()
})

test('a real failed build remains uninstalled, explains recovery and allows retry', async ({ admin }) => {
  await withSource(`node -e "process.exit(1)"`, async () => {
    renderApps(admin)
    await userEvent.click(await screen.findByRole('button', { name: 'Prepare and install' }))
    const error = await screen.findByRole('alert', undefined, { timeout: 15000 })
    expect(error).toHaveTextContent('Could not prepare and install other')
    expect(error).toHaveTextContent('Ask the operator')
    expect(await screen.findByRole('button', { name: 'Prepare and install' })).toBeEnabled()
    expect(screen.queryByRole('link', { name: 'Configure settings' })).not.toBeInTheDocument()
    expect(await admin.get('/api/apps')).toMatchObject({ catalog: [expect.objectContaining({ name: 'other', installed: false, preparation: expect.objectContaining({ state: 'failed' }) })] })
  })
}, 30000)

// #938: what this instance is running, and what changed in each app.
test('the page shows the build the instance runs and what changed in the selected app, each change linked to its issue', async ({ admin }) => {
  const sha = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
  const host = { RAILWAY_GIT_COMMIT_SHA: sha, RAILWAY_GIT_COMMIT_MESSAGE: 'Merge pull request #903 from example/branch\n\n#861 item 2: readers see no errors on a row', RAILWAY_GIT_REPO_OWNER: 'example-owner', RAILWAY_GIT_REPO_NAME: 'featherbase' } as const
  for (const [name, value] of Object.entries(host)) overrideVariable(name as keyof typeof host, value)
  // Four releases, newest first, as an app's manifest lists them.
  const releaseNotes = ['0.0.4', '0.0.3', '0.0.2', '0.0.1'].map(version => ({ version, changes: [`Release ${version}`] }))
  try {
    await withSource('true', async () => {
      renderApps(admin)
      const build = await screen.findByRole('region', { name: 'This build' })
      expect(within(build).getByRole('link', { name: 'a1b2c3d' })).toHaveAttribute('href', `https://github.com/example-owner/featherbase/commit/${sha}`)
      expect(build).toHaveTextContent('#861 item 2: readers see no errors on a row')
      expect(within(build).getByRole('link', { name: '#903' })).toHaveAttribute('href', 'https://github.com/example-owner/featherbase/issues/903')
      expect(within(build).getByRole('link', { name: 'Changes up to this build' })).toHaveAttribute('href', `https://github.com/example-owner/featherbase/commits/${sha}`)
      expect(build).toHaveTextContent(/Running since/)
      await userEvent.click(within(screen.getByRole('navigation', { name: 'Available apps' })).getByRole('button', { name: /Other tasks/ }))
      // The panel shows the three newest releases from the app's own manifest, newest first.
      // Issue references link the same way as the build's commit title above (#903).
      const notes = within(screen.getByRole('region', { name: 'Other tasks details' })).getByRole('region', { name: "What's new" })
      const versions = releaseNotes.map(note => note.version)
      expect(within(notes).getAllByRole('heading', { level: 4 }).map(heading => heading.textContent)).toEqual(versions.slice(0, 3))
      expect(notes).not.toHaveTextContent(versions[3])
    }, { releaseNotes })
  } finally {
    for (const name of Object.keys(host)) overrideVariable(name as keyof typeof host, undefined)
  }
})

test('a server started outside a checkout, with no commit named, says it was not told its commit', async ({ admin }) => {
  const outside = await mkdtemp(resolve(tmpdir(), 'apps-page-no-git-'))
  const here = process.cwd()
  await discoverAppLibrary([])
  process.chdir(outside)
  try {
    renderApps(admin)
    const build = await screen.findByRole('region', { name: 'This build' })
    expect(build).toHaveTextContent('Commit unknown: this server was not told which commit it was built from')
  } finally {
    process.chdir(here)
    await rm(outside, { recursive: true, force: true })
  }
})

test("an app's declarations read in words: a grant on chosen columns, a grant on basic columns, a scope provider's identifier systems, and its settings and secrets", async ({ admin }) => {
  await withSource('true', async () => {
    renderApps(admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    const permissions = within(details).getByRole('region', { name: 'Permissions' })
    expect(permissions).toHaveTextContent('read (quantity, validation_runs), edit')
    expect(details).toHaveTextContent('other_scope · Requires identifier systems: other-badge')
    expect(screen.getByText('other_region').closest('li')).toHaveTextContent('other_region · Required')
    expect(screen.getByText('OTHER_OPTIONAL_KEY').closest('li')).toHaveTextContent('OTHER_OPTIONAL_KEY · Optional · Missing')
  }, {
    roles: ['Other Worker'],
    permissions: [{ table: 'other.task', role: 'Other Worker', operations: { read: ['quantity', 'validation_runs'], update: '@basic' } }],
    scopeProvider: { name: 'other_scope', tables: ['other.task'], identifiers: ['other-badge'] },
    settings: [{ name: 'other_region', required: true }],
    secrets: [{ name: 'OTHER_OPTIONAL_KEY', optional: true }],
  })
})

test('an app that declares its actions by name lists them', async ({ admin }) => {
  await withSource('true', async () => {
    await renderApp('/featherbase/admin/apps', admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(within(details).getByRole('region', { name: 'What it adds' })).toHaveTextContent('Actionsclose_task')
  }, { actions: { version: 1, names: ['close_task'], tables: ['other.task'] } })
})

test('an app that declares its actions by name lists the Tables they write', async ({ admin }) => {
  await withSource('true', async () => {
    await renderApp('/featherbase/admin/apps', admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(within(details).getByRole('region', { name: 'What it adds' })).toHaveTextContent('Action Tablesother.task')
  }, { actions: { version: 1, names: ['close_task'], tables: ['other.task'] } })
})

test('an app that declares scheduled jobs lists them by name', async ({ admin }) => {
  await withSource('true', async () => {
    renderApps(admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(within(details).getByRole('region', { name: 'What it adds' })).toHaveTextContent('Scheduled jobsremind_owners, close_stale')
  }, { jobs: [
    { name: 'remind_owners', cadence: 'every minute', description: 'Remind owners of overdue tasks', documents: { owner_table: 'other.task', tables: ['other.task'] } },
    { name: 'close_stale', cadence: 'every minute', description: 'Close tasks nobody touched', documents: { owner_table: 'other.task', tables: ['other.task'] } },
  ] })
})

test('an app that declares no Table permissions says so', async ({ admin }) => {
  await withSource('true', async () => {
    renderApps(admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(within(details).getByRole('region', { name: 'Permissions' })).toHaveTextContent('No Table permissions declared.')
  }, { permissions: [] })
})

// An app built before discovery: the server needs no preparation to install it.
async function withBuiltPackage(run: () => Promise<void>) {
  const root = await mkdtemp(resolve('test/.apps-page-'))
  try {
    const source = resolve(root, 'other')
    await cp(resolve('../..', 'test-apps/other'), source, { recursive: true })
    await discoverAppLibrary([source], null)
    await run()
  } finally {
    cleanup()
    await discoverAppLibrary([])
    await loadInstalledApps()
    await rm(root, { recursive: true, force: true })
  }
}

test('an app already built is ready to install, and installs without preparing', async ({ admin }) => {
  await withBuiltPackage(async () => {
    renderApps(admin)
    const list = await screen.findByRole('navigation', { name: 'Available apps' })
    expect(within(list).getByRole('button', { name: /Other tasks/ })).toHaveTextContent('Not installed · Ready to install')
    const details = screen.getByRole('region', { name: 'Other tasks details' })
    expect(details).toHaveTextContent('Ready to install. Nothing is installed until you choose to install it on this instance.')
    const held = holdResponses('/api/install_app')
    await userEvent.click(within(details).getByRole('button', { name: 'Install app' }))
    await held.asked
    expect(within(details).getByRole('button', { name: 'Installing…' })).toBeDisabled()
    expect(within(details).getByText('Installing the app on this instance…')).toBeInTheDocument()
    held.release()
    expect(await within(details).findByText(/^Installed on this instance\./, {}, { timeout: 15000 })).toBeInTheDocument()
  })
}, 30000)

test('an installed app whose files are gone says they are unavailable', async ({ admin }) => {
  await withBuiltPackage(async () => {
    await admin.post('/api/apps/prepare-install', { name: 'other' })
    await discoverAppLibrary([], null)
    await loadInstalledApps()
    renderApps(admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(details).toHaveTextContent('Installed on this instance, but its files are unavailable. Ask the operator to restore the installed version.')
  })
}, 30000)

// Disabling stops an app for everyone, so it asks first; enabling acts at once.
test('an installed app is disabled after a confirmation, and enabled again in one click', async ({ admin }) => {
  await withBuiltPackage(async () => {
    await admin.post('/api/apps/prepare-install', { name: 'other' })
    await renderApp('/featherbase/admin/apps', admin)
    const details = await screen.findByRole('region', { name: 'Other tasks details' })
    expect(await within(details).findByText('Enabled')).toBeInTheDocument()
    await userEvent.click(within(details).getByRole('button', { name: 'Disable app' }))
    const dialog = screen.getByRole('alertdialog', { name: 'Disable Other tasks?' })
    expect(dialog).toHaveTextContent('Disabling Other tasks stops its pages, actions and jobs for everyone. Its data stays, and you can enable it again.')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus())
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))
    expect(await admin.get('/api/apps')).toMatchObject({ installed: [expect.objectContaining({ name: 'other', enabled: true })] })
    // Escape, or a click outside the question, leaves it too.
    await userEvent.click(within(details).getByRole('button', { name: 'Disable app' }))
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await userEvent.click(within(details).getByRole('button', { name: 'Disable app' }))
    await userEvent.click(screen.getByRole('alertdialog').parentElement!)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await userEvent.click(within(details).getByRole('button', { name: 'Disable app' }))
    await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Disable' }))
    expect(await within(details).findByRole('button', { name: 'Enable app' })).toBeInTheDocument()
    expect(details).toHaveTextContent('Disabled')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(await admin.get('/api/apps')).toMatchObject({ installed: [expect.objectContaining({ name: 'other', enabled: false })] })
    await userEvent.click(within(details).getByRole('button', { name: 'Enable app' }))
    expect(await within(details).findByRole('button', { name: 'Disable app' })).toBeInTheDocument()
    expect(await admin.get('/api/apps')).toMatchObject({ installed: [expect.objectContaining({ name: 'other', enabled: true })] })
  })
}, 30000)

// Committed: the page must read the catalog while the preparing request is still out.
committedTest('an app being prepared shows so in the list, and the page follows it until it is installed', async ({ admin }) => {
  await withSource(`node -e "setTimeout(() => require('fs').copyFileSync('server.mjs', 'built.mjs'), 1500)"`, async () => {
    const preparing = admin.post('/api/apps/prepare-install', { name: 'other' })
    try {
      await waitFor(async () => expect(await admin.get('/api/apps')).toMatchObject({ catalog: [expect.objectContaining({ preparation: { state: 'preparing' } })] }))
      renderApps(admin)
      const list = await screen.findByRole('navigation', { name: 'Available apps' })
      expect(within(list).getByRole('button', { name: /Other tasks/ })).toHaveTextContent('Preparing and installing…')
      expect(await screen.findByText(/^Installed on this instance\./, {}, { timeout: 15000 })).toBeInTheDocument()
    } finally {
      await preparing
    }
  })
}, 30000)
