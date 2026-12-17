// #1008, reshaped by #1236 (option A, 16-Nov-2026): the app switcher lists only
// the apps a person can open, a System Manager's included. A System Manager
// learns who an installed app opens for on Admin → Apps instead.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { resolve } from 'node:path'
import { discoverPackages } from 'server/src/runtime-packages'
import { test, expect, renderApp } from './pg-test'
import { appChoices } from './app-switcher'

const WAIT = { timeout: 10_000 }
type Admin = Parameters<typeof renderApp>[1]

// An app only a role opens: the grant-proof test app, opened by Gift Reader.
async function installGrantProof(admin: Admin) {
  await discoverPackages([resolve('../..', 'test-apps/grant-proof')])
  await admin.post('/api/install_app', { name: 'grantproof' })
}

test('a System Manager without the role does not find the app in the switcher, and Apps says who it opens for', async ({ admin, createUser }) => {
  await installGrantProof(admin)
  const manager = await createUser({ roles: ['System Manager'] })
  await renderApp('/featherbase/admin', manager)
  await waitFor(async () => expect((await appChoices(screen, WAIT)).length).toBeGreaterThan(0), WAIT)
  expect(await appChoices(screen, WAIT)).not.toContain('Grant proof')
  expect(screen.queryByTestId('app-switcher-closed')).toBeNull()

  await renderApp('/featherbase/admin/apps', manager)
  // The Apps page shows one app's details: choose Grant proof in its list.
  await userEvent.click(await screen.findByRole('button', { name: /Grant proof/ }, WAIT))
  const app = await screen.findByRole('region', { name: 'Grant proof details' }, WAIT)
  expect(within(app).getByTestId('app-opens-for')).toHaveTextContent(/^Opens for: Gift Reader\b/)
})

test('a System Manager holding the role finds the app in the switcher as usual', async ({ admin, createUser }) => {
  await installGrantProof(admin)
  const manager = await createUser({ roles: ['System Manager', 'Gift Reader'] })
  await renderApp('/featherbase/admin', manager)
  await waitFor(async () => expect(await appChoices(screen, WAIT)).toContain('Grant proof'), WAIT)
})

test("someone who isn't a System Manager keeps the shorter list", async ({ admin, createUser }) => {
  await installGrantProof(admin)
  await admin.post('/api/table_def', { name: 'Sw Note', columns: [{ column_name: 'note', column_type: 'Data' }] })
  await admin.post('/api/save_row', { table: 'Role', row: { row_id: 'Sw Reader' } })
  await admin.post('/api/save_row', { table: 'Permission', row: { ref_table: 'Sw Note', role: 'Sw Reader', operation: 'read', scope_mode: 'all' } })
  const reader = await createUser({ roles: ['Sw Reader'] })
  await renderApp('/featherbase/admin', reader)
  await waitFor(async () => expect((await appChoices(screen, WAIT)).length).toBeGreaterThan(0), WAIT)
  expect(await appChoices(screen, WAIT)).not.toContain('Grant proof')
})
