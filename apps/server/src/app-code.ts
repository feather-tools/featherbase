// #1757 (ADR 0034): an app made inside Featherbase, as the folder of code it becomes. The folder is an app like any
// other: its pages are the same files, unchanged; its Tables are declared under the names they have here, so
// installing the app takes them over with their rows (#1524, table-adoption.ts); its sidebar is the manifest's.
import { crc32 } from 'node:zlib'
import type { MadeAppItem } from 'shared'
import { sql } from './db'
import { AppError } from './errors'
import { isPrivileged } from './permissions'
import { compilePage } from './page-code'
import { SUPPORTED_PLATFORM_VERSIONS } from './runtime-packages'
import { tableDefSchema } from './table-engine'

export interface AppCode { folder: string; files: { path: string; text: string }[]; notes: string[] }

const json = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`
/** "reorder-plan" → "ReorderPlan": the name a page's component is imported under. */
const componentName = (page: string) => `${page.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('')}Page`

/** A stored value as a manifest states it: nothing for what is empty or the default. */
function stated<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) =>
    value !== undefined && value !== null && value !== '' && value !== false && !(Array.isArray(value) && !value.length))) as Partial<T>
}

/** The Table as an app declares it, or why this app cannot declare it. */
async function declared(name: string): Promise<{ table: Record<string, unknown>; rowTables: string[] } | { skipped: string }> {
  const [table] = await sql`select * from table_def where name = ${name} and archived_at is null`
  if (!table) return { skipped: `${name} is not here any more, so it was left out.` }
  if (table.system) return { skipped: `${name} is Featherbase's own Table: the app shows it, and does not declare it.` }
  if (table.owner_app) return { skipped: `${name} belongs to the app "${table.owner_app}": this app shows it, and does not declare it.` }
  if (table.data_source) return { skipped: `${name} reads an outside database: connect it on each instance; the app shows it, and does not declare it.` }
  const columns = await sql`select * from column_def where parent = ${name} order by position`
  const { system: _system, columns: parsed, ...def } = tableDefSchema.parse({ ...table, access_policy: table.access_policy ?? undefined, columns })
  return {
    table: { ...stated(def), name, label: def.label ?? name, columns: parsed.map((column) => stated(column)) },
    rowTables: parsed.flatMap((column) => (column.row_table ? [column.row_table] : [])),
  }
}

/** The app `name` as code. Only for people who may build. */
export async function appAsCode(user: string, name: string): Promise<AppCode> {
  if (!(await isPrivileged(user))) throw new AppError('PermissionError', 'Only people who may build can save an app as code')
  const [app] = await sql`select row_id as name, title, description, sidebar from app where row_id = ${name} and retired_at is null`
  if (!app) throw new AppError('NotFoundError', `There is no app "${name}"`)
  const items: MadeAppItem[] = Array.isArray(app.sidebar) ? app.sidebar : []
  const notes: string[] = []
  const title = String(app.title)

  // The pages, each file as it is here. A draft is what its builder sees, so a draft is what is saved.
  const pageNames = items.filter((item) => item.kind === 'Page').map((item) => item.name)
  const pageRows = pageNames.length
    ? await sql`select row_id as name, title, status, source, draft_source from page where retired_at is null and row_id in ${sql(pageNames)}`
    : []
  const pages = new Map<string, { title: string; text: string }>()
  for (const page of pageRows) {
    const text = String(page.draft_source ?? page.source ?? '')
    if (!text.trim()) { notes.push(`The page "${page.title}" has no code yet, so it was left out.`); continue }
    if (page.draft_source != null && page.status === 'Published') notes.push(`The page "${page.title}" has a draft that is not published: the draft is what was saved.`)
    if ((await compilePage(text)).code === null) notes.push(`The page "${page.title}" has mistakes here, so the app will not build until they are put right.`)
    pages.set(String(page.name), { title: String(page.title), text })
  }

  // The Tables the app declares: the sidebar's own, and the Tables their rows are kept in.
  const tables: Record<string, unknown>[] = []
  const labels = new Map<string, string>()
  const seen = new Set<string>()
  const wanted = items.filter((item) => item.kind === 'Table').map((item) => item.name)
  for (let at = 0; at < wanted.length; at++) {
    const tableName = wanted[at]!
    if (seen.has(tableName)) continue
    seen.add(tableName)
    const found = await declared(tableName)
    if ('skipped' in found) {
      notes.push(found.skipped)
      const [known] = await sql`select coalesce(label, name) as label from table_def where name = ${tableName}`
      if (known) labels.set(tableName, String(known.label))
      continue
    }
    tables.push(found.table)
    labels.set(tableName, String(found.table.label))
    wanted.push(...found.rowTables)
  }
  if (!tables.length)
    throw new AppError('ValidationError', 'Add a Table of the app\'s own to its sidebar first. An app in code opens for the people who may read its first Table, so it needs one.')
  const declaredNames = new Set(tables.map((table) => String(table.name)))
  const outside = [...new Set(tables.flatMap((table) => (table.columns as { reference_table?: string }[]).map((column) => column.reference_table)))]
    .filter((target): target is string => Boolean(target) && !declaredNames.has(target!))
  if (outside.length) notes.push(`Its Tables link to ${outside.join(', ')}, which the app does not declare: an instance needs ${outside.length === 1 ? 'it' : 'them'} before the app is installed.`)
  notes.push('Who may read or change each Table is not in the code. Here the roles that hold them keep them; for another instance, list them under "permissions" in featherbase.json.')

  // The sidebar, in the builder's order: each row opens a screen of the app's one page.
  const shown = items.filter((item) => (item.kind === 'Page' ? pages.has(item.name) : labels.has(item.name)))
  const labelOf = (item: MadeAppItem) => item.label ?? (item.kind === 'Page' ? pages.get(item.name)!.title : labels.get(item.name)!)
  const keyOf = (item: MadeAppItem) => `${item.kind === 'Page' ? 'page' : 'table'}=${item.name}`
  const addressOf = (item: MadeAppItem) => `?${item.kind === 'Page' ? 'page' : 'table'}=${encodeURIComponent(item.name)}`
  const manifest = {
    manifestVersion: 1,
    platformVersion: SUPPORTED_PLATFORM_VERSIONS.at(-1),
    name,
    version: '0.1.0',
    title,
    ...(app.description ? { summary: String(app.description).slice(0, 80) } : {}),
    client: 'dist/client',
    entryTable: tables[0]!.name,
    sidebar: { version: 1, sections: [{ id: 'main', items: shown.map((item) => ({ label: labelOf(item).slice(0, 40), icon: item.kind === 'Page' ? 'clipboard' : 'table', address: addressOf(item) })) }] },
    tables,
    permissions: [],
  }

  const screens = shown.map((item) => item.kind === 'Page'
    ? `  ${JSON.stringify(keyOf(item))}: () => <${componentName(item.name)} />,`
    : `  ${JSON.stringify(keyOf(item))}: () => <TableScreen table=${JSON.stringify(item.name)} title=${JSON.stringify(labelOf(item))} />,`)
  const main = `/// <reference types="vite/client" />
// ${title}: the app's one page. featherbase.json lists the sidebar's rows; each opens one of the screens below.
// Saved as code from the app made inside Featherbase (ADR 0034). The pages in ./pages are the same files.
import { createElement, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { PageHeader, TableList, THEME_CHANGE_EVENT, ToastProvider, paintTheme } from '@featherbase/ui-kit'
import './style.css'
${[...pages.keys()].map((page) => `import ${componentName(page)} from './pages/${page}'`).join('\n')}

/** A Table of the app, as Featherbase lists any Table. */
function TableScreen({ table, title }: { table: string; title: string }) {
  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={title} />
      <TableList table={table} />
    </div>
  )
}

const SCREENS: Record<string, () => ReactNode> = {
${screens.join('\n')}
}
const FIRST = ${JSON.stringify(shown[0] ? keyOf(shown[0]) : '')}

function App() {
  const asked = new URLSearchParams(location.search)
  const key = asked.has('page') ? \`page=\${asked.get('page')}\` : asked.has('table') ? \`table=\${asked.get('table')}\` : FIRST
  const Screen = SCREENS[key] ?? SCREENS[FIRST]
  return (
    <div className="app-shell">
      {createElement('featherbase-sidebar', { className: 'app-sidebar', 'aria-label': ${JSON.stringify(title)} })}
      <main className="app-main">
        <ToastProvider>{Screen ? <Screen /> : null}</ToastProvider>
      </main>
    </div>
  )
}

// The shared top bar tells the page which theme it painted: on <html> once it has painted, and with an event on
// each change.
const painted = document.documentElement.getAttribute('data-featherbase-theme')
paintTheme(painted === 'light' || painted === 'dark' ? painted : 'device')
window.addEventListener(THEME_CHANGE_EVENT, (event) => {
  const theme = (event as CustomEvent<{ theme: 'light' | 'dark' }>).detail?.theme
  if (theme === 'light' || theme === 'dark') paintTheme(theme)
})
createRoot(document.getElementById('root')!).render(<App />)
`

  const files = [
    { path: 'featherbase.json', text: json(manifest) },
    { path: 'package.json', text: json({
      name, private: true, type: 'module', featherbase: 'featherbase.json', files: ['featherbase.json', 'dist'],
      scripts: { build: 'tsc --noEmit && vite build', typecheck: 'tsc --noEmit' },
      dependencies: { react: '^19.3.1', 'react-dom': '^19.3.1', '@featherbase/sdk': 'file:../.featherbase/featherbase-sdk.tgz', '@featherbase/ui-kit': 'file:../.featherbase/featherbase-ui-kit.tgz' },
      devDependencies: { '@tailwindcss/vite': '^4.3.3', '@types/react': '^19.3.0', '@types/react-dom': '^19.3.0', '@vitejs/plugin-react': '^6.1.2', tailwindcss: '^4.3.3', typescript: '^7.0.2', vite: '^8.3.5' },
    }) },
    { path: 'vite.config.ts', text: `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { featherbasePackage } from '@featherbase/sdk/vite'

// React and the platform's UI come from the platform at run time; the preset leaves them out of the build.
export default defineConfig({
  plugins: [react(), tailwindcss(), featherbasePackage()],
  build: { outDir: 'dist/client', emptyOutDir: true },
})
` },
    { path: 'tsconfig.json', text: json({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'bundler', jsx: 'react-jsx', strict: true, skipLibCheck: true, noEmit: true, lib: ['ES2022', 'DOM', 'DOM.Iterable'] }, include: ['src'] }) },
    { path: 'index.html', text: `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${title.replace(/[<&]/g, '')}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
` },
    { path: 'src/style.css', text: `/* The platform's stylesheet comes from the platform, once, in a layer below this one. The app's own Tailwind knows
   the platform's tokens by reference and scans only the app's own source. */
@layer theme, base, components, utilities;
@import 'tailwindcss/theme.css' layer(theme) theme(reference);
@import '@featherbase/ui-kit/theme.css' layer(theme) theme(reference);
@import 'tailwindcss/utilities.css' layer(utilities) source(none);
@source './';

body { margin: 0; background: var(--color-canvas); color: var(--color-ink); }
.app-shell { display: grid; grid-template-columns: auto minmax(0, 1fr); height: calc(100vh - var(--featherbase-bar-height, 48px)); }
.app-main { min-width: 0; overflow: auto; padding: 24px; }
` },
    { path: 'src/main.tsx', text: main },
    ...[...pages].map(([page, { text }]) => ({ path: `src/pages/${page}.tsx`, text })),
  ]
  return { folder: name, files, notes }
}

/** The files as one zip, each stored as it is under the app's folder. */
export function zipOf(code: AppCode): Uint8Array {
  const local: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const file of code.files) {
    const name = Buffer.from(`${code.folder}/${file.path}`)
    const data = Buffer.from(file.text)
    const sum = crc32(data)
    // Version 2.0, names in UTF-8, stored; the date is 01-Jan-2026, so the same app is the same zip.
    const shared = Buffer.alloc(26)
    shared.writeUInt16LE(20, 0); shared.writeUInt16LE(0x0800, 2); shared.writeUInt16LE(0, 4); shared.writeUInt16LE(0, 6); shared.writeUInt16LE(((2026 - 1980) << 9) | (1 << 5) | 1, 8)
    shared.writeUInt32LE(sum, 10); shared.writeUInt32LE(data.length, 14); shared.writeUInt32LE(data.length, 18); shared.writeUInt16LE(name.length, 22); shared.writeUInt16LE(0, 24)
    const head = Buffer.alloc(4); head.writeUInt32LE(0x04034b50, 0)
    local.push(head, shared, name, data)
    const entry = Buffer.alloc(6); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4)
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10)
    central.push(entry, shared, tail, name)
    offset += 30 + name.length + data.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(code.files.length, 8); end.writeUInt16LE(code.files.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16)
  return new Uint8Array(Buffer.concat([...local, directory, end]))
}
