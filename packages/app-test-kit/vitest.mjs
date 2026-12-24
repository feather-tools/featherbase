// The Vitest settings an app's platform tests run with. Plain JavaScript: a
// config file is loaded by Node itself, which will not read TypeScript from
// node_modules.
//
//   // vitest.platform.config.ts, in the app
//   import { platformTests } from '@featherbase/app-test-kit/vitest'
//   export default platformTests({ root: import.meta.dirname, include: ['platform-test/**/*.test.ts'] })
//
// The database is DATABASE_URL, or featherbase_test on this machine. It is
// migrated before the run. Tests run one file at a time: they share one job queue.
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The real UI kit and SDK, for a test (#1675). A page gets them from the platform at run time; a
 * client's packs hold their types only, so a test that renders the kit would find no code. The test
 * kit carries both packages' source (platform/, written by tools/pack-app-packages.mjs); in the
 * platform's own checkout they are its siblings. Every name either package exports points at its
 * source, and React stays the app's one copy.
 */
export function platformModules() {
  const carried = fileURLToPath(new URL('./platform/', import.meta.url))
  const base = existsSync(carried) ? carried : fileURLToPath(new URL('../', import.meta.url))
  const alias = []
  for (const folder of ['ui-kit', 'sdk']) {
    const pkg = JSON.parse(readFileSync(join(base, folder, 'package.json'), 'utf8'))
    for (const [subpath, target] of Object.entries(pkg.exports)) {
      const file = typeof target === 'string' ? target : target.default
      if (!file) continue
      const name = subpath === '.' ? pkg.name : `${pkg.name}${subpath.slice(1)}`
      alias.push({ find: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}$`), replacement: join(base, folder, file) })
    }
  }
  // The carried source is TypeScript inside node_modules: Vitest compiles it rather than handing it to Node.
  return { alias, dedupe: ['react', 'react-dom'], inline: [/@featherbase[\\/]/] }
}

export function platformTests({ root, include, env = {}, test = {}, ...rest }) {
  // The kit's fixture and the test files must share the app's one copy of
  // Vitest (and of React, for a page test), wherever the kit itself sits.
  const fromApp = createRequire(join(root, 'package.json'))
  const vitest = join(dirname(fromApp.resolve('vitest/package.json')), 'dist/index.js')
  const modules = platformModules()
  const own = rest.resolve?.alias ?? {}
  const aliases = Array.isArray(own) ? own : Object.entries(own).map(([find, replacement]) => ({ find, replacement }))
  return {
    root,
    ...rest,
    resolve: { ...rest.resolve, alias: [{ find: 'vitest', replacement: vitest }, ...aliases, ...modules.alias], dedupe: [...modules.dedupe, ...(rest.resolve?.dedupe ?? [])] },
    test: {
      include,
      fileParallelism: false,
      testTimeout: 15_000,
      // The development sign-in: a test signs people in without a password.
      env: { ALLOW_MOCK_OAUTH: '1', ...env },
      globalSetup: [fileURLToPath(new URL('./src/global-setup.ts', import.meta.url))],
      ...test,
      // The kit, the server and shared ship TypeScript source.
      server: { deps: { inline: ['feather-testing-postgres', /@featherbase[\\/]/, ...(test.server?.deps?.inline ?? [])] } },
    },
  }
}
