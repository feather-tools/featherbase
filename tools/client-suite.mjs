/**
 * A client's own tests that need the platform's test harness live with the client,
 * in client-apps/<client>/platform-suite/{server,web}, and leave with it (#1570).
 * The server's and the web app's Vitest configs include them by a glob that
 * matches nothing once the folder is gone.
 *
 * Such a file sits outside apps/server and apps/web, so a package it names
 * (`feather-testing-postgres`, `react`) is not installed above it. This plugin
 * resolves those names as a file of the suite that runs it would.
 *
 * The client's packages those tests open are installed at the client's root,
 * where the kit and the SDK are types-only packs (#1625). In the platform's
 * suite the real ones are the platform's own, with the suite's one React, so a
 * client package's file gets those names from the suite too; its other
 * packages stay its own (#1675).
 */
import path from 'node:path'

const IN_SUITE = /[\\/]client-apps[\\/][^\\/]+[\\/]platform-suite[\\/]/
const IN_CLIENT = /[\\/]client-apps[\\/][^\\/]+[\\/]/
/** The names a client package's page gets from the platform at run time (the preset's PLATFORM_MODULES, with their subpaths). */
const PLATFORM_NAMES = /^(@featherbase\/(ui-kit|sdk)|react|react-dom)(\/.*)?$/

/** @param {string} suiteRoot the folder of the suite that runs the files (apps/server or apps/web) */
export function clientSuite(suiteRoot) {
  const asIfFrom = path.join(suiteRoot, 'test', 'client-suite.ts')
  return {
    name: 'featherbase:client-suite',
    enforce: 'pre',
    async resolveId(id, importer, options) {
      if (!importer || !IN_CLIENT.test(importer)) return null
      if (/^[./\0]/.test(id) || id.startsWith('node:') || path.isAbsolute(id)) return null
      if (!IN_SUITE.test(importer) && !PLATFORM_NAMES.test(id)) return null
      return this.resolve(id, asIfFrom, { ...options, skipSelf: true })
    },
  }
}
