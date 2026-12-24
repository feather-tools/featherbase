// A disposable checkout holding apps as source only, for what the Apps page offers and prepares: Repairs as an app the
// platform ships, a client's app Dash, and one of the platform's own test apps, which is offered to nobody.
import { cp, mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { REPAIRS } from 'server/test/made-up-app'

const REPO = resolve('../..')
export const DASH = join(REPO, 'test-apps/fixtures/client-dash-stand-in')

/** The checkout's folder, for the caller to remove. `broken` damages Repairs' compiler configuration. */
export async function sourceCheckout(broken = false) {
  // Inside the test folder: the server imports the built app from it, and
  // the test runner loads modules only from inside the checkout.
  const scratch = await mkdtemp(resolve('test/.source-checkout-'))
  await mkdir(join(scratch, '.git'))
  // The client app arrives as source: its built server module is left out.
  for (const [from, to] of [[REPAIRS.directory, 'example-apps/repairs'], [DASH, 'client-apps/acme/dash'], [join(REPO, 'test-apps/other'), 'test-apps/other']] as const)
    await cp(from, join(scratch, to), { recursive: true, preserveTimestamps: true,
      filter: (f) => !['node_modules', 'dist', 'coverage', 'server.mjs'].includes(basename(f)) })
  // The workspace packages Repairs reads, beside it as in the checkout (only read).
  await symlink(join(REPO, 'packages'), join(scratch, 'packages'), 'dir')
  // Repairs' installed dependencies, copied: a build that reinstalls them must
  // never reach the checkout's own through a link.
  await cp(join(REPAIRS.directory, 'node_modules'), join(scratch, 'example-apps/repairs/node_modules'),
    { recursive: true, preserveTimestamps: true, verbatimSymlinks: true })
  // A damaged app: its declarations are untouched, but the compiler
  // configuration its build needs is gone. (Removing the file would let the
  // compiler find the web app's own, above this folder.)
  if (broken) await writeFile(join(scratch, 'example-apps/repairs/tsconfig.json'), JSON.stringify({ extends: './missing-tsconfig.json' }))
  return scratch
}
