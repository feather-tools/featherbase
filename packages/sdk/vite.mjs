// The Vite preset a package's build uses (ADR 0030 §4): `@featherbase/sdk/vite`.
//
//   import { defineConfig } from 'vite'
//   import react from '@vitejs/plugin-react'
//   import { featherbasePackage } from '@featherbase/sdk/vite'
//   export default defineConfig({ plugins: [react(), featherbasePackage()] })
//
// The build leaves the platform's modules out. The page imports them by name, and the
// platform answers each name at run time: the server writes an import map into the package's
// index.html that points every name below at the copy it serves (apps/server/src/platform-modules.ts).
// So a package's page shares one React and one UI kit with the platform, and a platform fix reaches
// it at the next deploy with no rebuild.
//
// Plain JavaScript, with no static imports: it is the one file of the platform's a package's build
// runs, and it ships in the types-only output (tools/pack-app-packages.mjs).
//
// Under Vitest a package's component tests need the kit's and the SDK's code, which the types-only
// packs don't hold: the preset points both names at the source the test kit carries (#1675), so the
// same vite.config serves the page build and the tests.

/** The names a package's page gets from the platform at run time, and nothing else. The platform's
 *  modules build (apps/web/vite.modules.config.ts) builds one module for each. */
export const PLATFORM_MODULES = Object.freeze([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@featherbase/ui-kit',
  '@featherbase/sdk',
])

/** A package's build: relative asset URLs (the platform serves the page under the package's own
 *  address) and the platform's modules left out. */
export function featherbasePackage() {
  return {
    name: 'featherbase-package',
    async config(config) {
      const page = { base: './', build: { rollupOptions: { external: [...PLATFORM_MODULES] } } }
      if (!process.env.VITEST) return page
      const modules = await testModules(config.root ?? process.cwd())
      return modules ? { ...page, resolve: { alias: modules.alias, dedupe: modules.dedupe }, test: { server: { deps: { inline: modules.inline } } } } : page
    },
  }
}

/** The test kit's real modules, or null where the kit's name already has its code (the platform's own checkout). */
async function testModules(root) {
  const { createRequire } = await import('node:module')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const from = createRequire(join(root, 'package.json'))
  let kit
  try { kit = from.resolve('@featherbase/app-test-kit/vitest') } catch {
    // The packs mark the kit they hold (featherbasePlatform): only there is the code missing.
    const { existsSync, readFileSync } = await import('node:fs')
    const kitFile = (from.resolve.paths('@featherbase/ui-kit') ?? []).map((dir) => join(dir, '@featherbase/ui-kit/package.json')).find((file) => existsSync(file))
    if (!kitFile || !JSON.parse(readFileSync(kitFile, 'utf8')).featherbasePlatform) return null
    throw new Error('A component test needs the UI kit\'s code, and @featherbase/ui-kit holds its types only. Add "@featherbase/app-test-kit": "file:../.featherbase/featherbase-app-test-kit.tgz" to this package\'s devDependencies, then run npm install at the repository\'s root (docs/GETTING-STARTED.md, "One install per repository")')
  }
  return (await import(pathToFileURL(kit).href)).platformModules()
}
