// #1673: a person's own choice in an app, through the sdk's client as an app's page uses it, against the in-process
// server. What the server refuses, and View as, are in apps/server/test/scenarios/personal-preferences.test.ts.
import { join, resolve } from 'node:path'
import { afterEach } from 'vitest'
import type { TestClient } from 'feather-testing-postgres'
import { appClient } from '@featherbase/sdk'
import { signPageCallsAs } from '@featherbase/ui-kit'
import { discoverAppLibrary } from 'server/src/app-library'
import { loadInstalledApps } from 'server/src/apps'
import { discoverPackages } from 'server/src/runtime-packages'
import { scenarioFor } from 'server/test/scenario'
import { test, expect } from '../pg-test'

const scenario = scenarioFor(test, 'personal-preferences')
const app = (name: string) => join(resolve('../..'), 'test-apps', name)

afterEach(async () => {
  localStorage.clear()
  signPageCallsAs({})
  await discoverAppLibrary([])
  await loadInstalledApps()
})

/** A page of `name` in a browser that has kept nothing but `as`'s sign-in. */
const pageOf = (name: string, as: TestClient) => {
  localStorage.clear()
  localStorage.setItem('fc_token', as.token!)
  return appClient(name, '0.0.1', { storedSignIn: true })
}

scenario('A choice follows the person to another device', async ({ admin, createUser }, step) => {
  const asha = await createUser({ email: 'asha@example.test', roles: [] })
  const bala = await createUser({ email: 'bala@example.test', roles: [] })
  await step('the apps "other" and "planner" are installed', async () => {
    expect(await discoverPackages([app('other'), app('planner')])).toEqual([])
    for (const name of ['other', 'planner']) await admin.post('/api/install_app', { name })
  })
  await step('Asha saves the choice "layout" as "Tiles" on a page of "other"', () => pageOf('other', asha).saveChoice('layout', 'Tiles'))
  await step('a page of "other" on another device reads "Tiles" for Asha', async () =>
    expect(await pageOf('other', asha).choice('layout')).toBe('Tiles'))
  await step('it reads nothing for Bala', async () => expect(await pageOf('other', bala).choice('layout')).toBeNull())
  await step('a page of "planner" reads nothing for Asha under the same name', async () => {
    const planner = pageOf('planner', asha)
    expect(await planner.choice('layout')).toBeNull()
    await planner.saveChoice('layout', { columns: 2 })
    expect(await planner.choice('layout')).toEqual({ columns: 2 })
    expect(await pageOf('other', asha).choice('layout')).toBe('Tiles')
  })
})
