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
// Plain JavaScript, with no imports: it is the one file of the platform's a package's build runs,
// and it ships in the types-only output (tools/pack-app-packages.mjs).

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
    config: () => ({
      base: './',
      build: { rollupOptions: { external: [...PLATFORM_MODULES] } },
    }),
  }
}
