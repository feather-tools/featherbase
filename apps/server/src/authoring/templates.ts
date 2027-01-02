// The files a generator writes, as their author would: short, typed, and with a line on what to change first.
// Versions of the build tools are the platform's own web app's, so a new app builds with what the platform is built with.
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const platform = resolve(import.meta.dirname, '../../../..')
/** The guide for agents, as npm installs it with the SDK. */
export const GUIDE = 'node_modules/@featherbase/sdk/agent/SKILL.md'

function versions(names: string[]): Record<string, string> {
  const pkg = JSON.parse(readFileSync(join(platform, 'apps/web/package.json'), 'utf8'))
  const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>
  return Object.fromEntries(names.map((name) => [name, all[name]!]))
}
const sorted = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
const packed = (...names: string[]) => Object.fromEntries(names.map((name) => [`@featherbase/${name}`, `file:../.featherbase/featherbase-${name}.tgz`]))
const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`

const SERVER_BUILD = 'vite build --config vite.server.config.ts'
/** The build of an app with no page, and of one with a page: make:page turns the first into the second. */
export const BUILD = { server: `tsc --noEmit && ${SERVER_BUILD}`, page: `tsc --noEmit && vite build && ${SERVER_BUILD}` }

export const packageJson = (name: string) => json({
  name, private: true, type: 'module', featherbase: 'featherbase.json', files: ['featherbase.json', 'dist'],
  scripts: {
    build: BUILD.server,
    typecheck: 'tsc --noEmit',
    test: 'npm run build && vitest run --config vitest.platform.config.ts',
  },
  dependencies: packed('sdk', 'ui-kit'),
  devDependencies: sorted({ ...packed('app-test-kit'), ...versions(['@types/node', '@types/react', 'typescript', 'vite', 'vitest']) }),
})

/** What a page adds to an app's package.json. */
export const PAGE_DEPENDENCIES = {
  dependencies: () => versions(['react', 'react-dom']),
  devDependencies: () => versions(['@tailwindcss/vite', '@types/react-dom', '@vitejs/plugin-react', 'tailwindcss']),
}

export const tsconfig = json({
  compilerOptions: {
    target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', resolveJsonModule: true, jsx: 'react-jsx',
    strict: true, skipLibCheck: true, noEmit: true, types: ['node'], lib: ['ES2022', 'DOM', 'DOM.Iterable'],
  },
  include: ['src'],
})

export const serverTs = `// What the platform runs for this app. It loads this file once, built to dist/server.mjs, and holds it to
// featherbase.json: each action and read declared there is exported here, and nothing else is.
import declaration from '../featherbase.json'
import * as actions from './actions'
import * as reads from './reads'

export const platformVersion = declaration.platformVersion
export { actions, reads }
`
export const operationIndex = (kind: 'action' | 'read') =>
  `// Each ${kind} of the app, one file each. \`featherbase make:${kind} <name>\` adds the file, its line here and its declaration.\nexport {}\n`

export const serverConfig = `import { defineConfig } from 'vite'

// The app's server module, as the one file featherbase.json names under "server".
export default defineConfig({
  build: { ssr: 'src/server.ts', outDir: 'dist', emptyOutDir: false, rollupOptions: { output: { entryFileNames: 'server.mjs' } } },
  ssr: { noExternal: true },
})
`
export const pageConfig = `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { featherbasePackage } from '@featherbase/sdk/vite'

// React, the UI kit and the SDK come from the platform when the page runs; the preset leaves them out of the build.
export default defineConfig({
  plugins: [react(), tailwindcss(), featherbasePackage()],
  build: { outDir: 'dist/client', emptyOutDir: true },
})
`
export const testConfig = `import { platformTests } from '@featherbase/app-test-kit/vitest'

// The app's tests, on the platform's real server. Each test's changes to the database are undone when it ends.
// The database is DATABASE_URL, or featherbase_test on this machine.
export default platformTests({ root: import.meta.dirname, include: ['platform-test/**/*.test.ts'] })
`

export const siteTs = (app: string) => `import { resolve } from 'node:path'
import { expect } from 'vitest'
import { discoverPackages, type TestClient } from '@featherbase/app-test-kit'
import { version } from '../featherbase.json'

/** The app on a site: found as it was last built, and installed. */
export async function install(admin: TestClient) {
  expect(await discoverPackages([resolve(import.meta.dirname, '..')])).toEqual([])
  await admin.post('/api/install_app', { name: '${app}' })
}

/** A call as the app's own page makes it: each one names the version the page was built at. */
export const call = (as: TestClient, path: string, body?: unknown) => as.fetch(path, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'Content-Type': 'application/json', 'X-Featherbase-App-Version': \`${app}@\${version}\` },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
})
export const act = (as: TestClient, name: string, payload: Record<string, unknown> = {}) =>
  call(as, \`/api/app_actions/${app}/\${name}\`, { idempotencyKey: crypto.randomUUID(), payload })
export const read = (as: TestClient, name: string, payload: Record<string, unknown> = {}) =>
  call(as, \`/api/app_reads/${app}/\${name}\`, { payload })
`
const testImports = (...names: string[]) => `import { expect } from 'vitest'
import { test } from '@featherbase/app-test-kit'
import { ${names.join(', ')} } from './site'
`
export const appTest = (role: string, table: string) => `${testImports('call', 'install')}
test('the app installs, and its role decides who reads its rows', async ({ admin, createUser }) => {
  await install(admin)
  const member = await createUser({ roles: ['${role}'] })
  const other = await createUser({ roles: [] })
  expect((await call(member, '/api/table/${table}')).status).toBe(200)
  expect((await call(other, '/api/table/${table}')).status).toBe(403)
})
`
export const pageTest = (app: string, title: string) => `${testImports('install')}
test('the page opens', async ({ admin }) => {
  await install(admin)
  const page = await admin.fetch('/${app}/', { headers: { accept: 'text/html' } })
  expect(page.status).toBe(200)
  expect(await page.text()).toContain(${JSON.stringify(`<title>${title}</title>`)})
})
`

export const actionTs = (name: string, table: string, label: string) => `import type { RuntimeActionHandler } from '@featherbase/sdk'

/** Say here what this does, for whom, and when it is refused. featherbase.json says the same, for an agent. */
export const ${name}: RuntimeActionHandler = async ({ payload, documents, reject }) => {
  const { row } = (payload ?? {}) as { row?: string | number }
  if (!row) return reject(${JSON.stringify(`Choose a ${label} first`)}, { row: 'Required' })
  // Read and changed as the person who asks: a row they may not reach is refused here.
  const found = await documents.get('${table}', String(row))
  // Change it, all in one transaction with its history:
  // await documents.update('${table}', { row_id: found.row_id, updated_at: found.updated_at, … })
  return { row: found.row_id }
}
`
export const readTs = (name: string, table: string, fields: string[]) => `import type { RuntimeReadHandler } from '@featherbase/sdk'

/** Say here what this answers, and for whom. featherbase.json says the same, for an agent. */
export const ${name}: RuntimeReadHandler = async ({ documents }) => {
  // Only the rows the person who asks may read.
  const rows = await documents.list('${table}', { fields: ${JSON.stringify(fields).replaceAll('"', "'").replaceAll(',', ', ')}, limit_page_length: 50 })
  return { rows }
}
`
/** `sample`: a row of the Table that can be saved, or null where one of its required columns needs another row first. */
export const operationTest = (kind: 'action' | 'read', name: string, table: string, sample: Record<string, unknown> | null) => {
  const made = sample ? `  const made = await (await call(admin, '/api/table/${table}', ${JSON.stringify(sample)})).json() as { row_id: string | number }\n` : ''
  const works = `test('${name} ${kind === 'action' ? 'runs on a row' : 'answers'}', async ({ admin }) => {
  await install(admin)
${made}  const answer = await ${kind === 'action' ? `act(admin, '${name}', { row: made.row_id })` : `read(admin, '${name}')`}
  expect(answer.status).toBe(200)
${made ? `  expect(await answer.json()).toMatchObject({ result: ${kind === 'action' ? '{ row: made.row_id }' : '{ rows: [{ row_id: made.row_id }] }'} })\n` : ''}})
`
  const refuses = `test('${name} says what is missing', async ({ admin }) => {
  await install(admin)
  const refused = await act(admin, '${name}')
  expect(await refused.json()).toMatchObject({ error: { type: 'ValidationError', message: expect.stringContaining('first') } })
})
`
  const tests = kind === 'read' ? [works] : sample ? [works, refuses] : [refuses]
  return `${testImports(...[kind === 'action' ? 'act' : 'read', ...(sample ? ['call'] : []), 'install'].sort())}\n${tests.join('\n')}`
}

export const indexHtml = (title: string) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title}</title>
  </head>
  <body>
    <div class="shell">
      <featherbase-sidebar aria-label="${title}"></featherbase-sidebar>
      <main><div id="root"></div></main>
    </div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`
export const mainTsx = (table: string) => `import { createRoot } from 'react-dom/client'
import { RecordList, ToastProvider } from '@featherbase/ui-kit'
import './client'
import './style.css'

// The platform's own list: search, sort, groups and stars, as a table, a board or cards, with the open record beside it.
// It lists the first 500 rows, and has no filters or saved views yet. The top bar and the sidebar are the platform's too;
// the sidebar's rows are in featherbase.json.
createRoot(document.getElementById('root')!).render(
  <ToastProvider>
    <RecordList table="${table}" />
  </ToastProvider>,
)
`
export const clientTs = (app: string) => `import { appClient } from '@featherbase/sdk'
import { version } from '../featherbase.json'

/** The app's reads and actions for its screens: app.read('…'), app.act('…', { … }). The kit's parts on the page go by the
 *  same version, so a page left open over an upgrade says so and is loaded again. */
export const app = appClient('${app}', version)
`
export const styleCss = `/* The platform's stylesheet comes from the platform. Here Tailwind knows its colours and sizes by name (bg-canvas,
   text-ink, rounded-control) and writes only the classes this app's own source uses. */
@layer theme, base, components, utilities;
@import 'tailwindcss/theme.css' layer(theme) theme(reference);
@import '@featherbase/ui-kit/theme.css' layer(theme) theme(reference);
@import 'tailwindcss/utilities.css' layer(utilities) source(none);
@source './';

body { margin: 0; }
.shell { display: grid; grid-template-columns: auto minmax(0, 1fr); height: 100dvh; }
.shell > main { display: flex; min-height: 0; }
#root { display: flex; flex: 1; min-width: 0; }
`

export const viteEnv = `/// <reference types="vite/client" />\n`
export const gitignore = 'node_modules/\ndist/\n'
export const claudeMd = `# CLAUDE.md

This repository holds apps for Featherbase. Before you change one, read \`${GUIDE}\`: what the
platform gives an app, the rules an app keeps, and the commands that make and check one. It comes with the platform
version this repository is built against. If it is not there, run \`npm install\`.

Work is done when \`featherbase doctor\` says so.
`
