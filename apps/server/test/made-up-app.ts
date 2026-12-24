// A made-up app from test-apps/, as a test installs and calls it: its folder, its version, and clients that name that
// version, as the app's own page does.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect } from 'vitest'
import { makeClient, type CreateUserFn, type TestClient } from 'feather-testing-postgres'
import { discoverPackages } from '../src/runtime-packages'

export function madeUpApp(folder: string) {
  // The server's suite runs from apps/server and the web app's from apps/web.
  const directory = resolve('../..', 'test-apps', folder)
  const { name, version } = JSON.parse(readFileSync(resolve(directory, 'featherbase.json'), 'utf8')) as { name: string; version: string }
  const pinned = (client: TestClient) => makeClient({ request: (path, init) => client.fetch(String(path), {
    ...init, headers: { ...(init?.headers as Record<string, string>), 'X-Featherbase-App-Version': `${name}@${version}` },
  }) }, client.token, client.user)
  return {
    directory, name, version, pinned,
    async install(admin: TestClient) {
      expect(await discoverPackages([directory])).toEqual([])
      await admin.post('/api/install_app', { name })
    },
    /** For `test.extend(...)`: every client names the app's version. */
    pinning: {
      admin: async ({ admin }: { admin: TestClient }, use: (client: TestClient) => Promise<void>) => use(pinned(admin)),
      createUser: async ({ createUser }: { createUser: CreateUserFn }, use: (create: CreateUserFn) => Promise<void>) =>
        use(async (options) => pinned(await createUser(options))),
    },
  }
}

/** Repairs, the app most tests that need an app with a page and actions use. */
export const REPAIRS = madeUpApp('repairs')
/** Stands in for the Tickets app a client installs from its own repository, for what the platform itself does with it. */
export const TICKETS = madeUpApp('fixtures/tickets-stand-in')
