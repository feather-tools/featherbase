// The platform's modules for packages' pages (ADR 0030 §4, "way 3"): one ES module for each name a
// package's build leaves out (PLATFORM_MODULES, the preset's own list), the platform's stylesheet, and
// a manifest the server reads to write the import map (apps/server/src/platform-modules.ts).
//
//   pnpm --filter web build:modules            -> apps/web/dist-modules/
//
// One build, so the six modules share their chunks: one React, one copy of each component, one toast
// and theme state, whichever module a page reached it through. React is CommonJS, so each of its names
// gets a small ES entry that re-exports it by name.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { PLATFORM_MODULES } from '../../packages/sdk/vite.mjs'

const web = fileURLToPath(new URL('.', import.meta.url))
const uiKit = join(web, '../../packages/ui-kit')
export const MODULES_DIR = join(web, 'dist-modules')
/** The file the server reads: the version, each name's module and the stylesheet. */
export const MODULES_MANIFEST = 'featherbase-modules.json'
const STYLESHEET = 'ui-kit.css'
/** #1410: the module and the look a runtime page's frame loads (apps/server/src/page-frame.ts). */
const PAGE_LOOK = { stylesheet: 'page-look.css', script: 'page-look.js' }

/** A name's module file: `react-dom/client` -> `react-dom-client.js`, `@featherbase/ui-kit` -> `ui-kit.js`. */
export const moduleFile = (name: string) => `${name.replace(/^@featherbase\//, '').replace(/\//g, '-')}.js`

const SOURCE: Record<string, string> = {
  '@featherbase/ui-kit': join(uiKit, 'src/index.ts'),
  '@featherbase/sdk': join(web, '../../packages/sdk/src/index.ts'),
}
const VIRTUAL = 'featherbase-module:'
const requireFromWeb = createRequire(join(web, 'package.json'))
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

/** React's own names as ES exports, from the copy the platform's screens use. */
function reactEntries(): Plugin {
  return {
    name: 'featherbase-react-entries',
    resolveId: (id) => (id.startsWith(VIRTUAL) ? `\0${id}` : null),
    load(id) {
      if (!id.startsWith(`\0${VIRTUAL}`)) return null
      const name = id.slice(VIRTUAL.length + 1)
      const names = Object.keys(requireFromWeb(name)).filter((key) => IDENTIFIER.test(key) && key !== 'default')
      return `import M from '${name}'\nexport default M\nexport const { ${names.join(', ')} } = M\n`
    },
  }
}

/** The commit the platform was built from, when it is known: Railway's, or the checkout's. */
function commit(): string {
  const named = process.env.FEATHERBASE_COMMIT ?? process.env.RAILWAY_GIT_COMMIT_SHA
  if (named?.trim()) return named.trim().slice(0, 12)
  try { return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: web, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return 'local' }
}

const filesIn = (dir: string, prefix = ''): string[] => readdirSync(join(dir, prefix)).flatMap((entry) => {
  const file = join(prefix, entry)
  return statSync(join(dir, file)).isDirectory() ? filesIn(dir, file) : [file]
}).sort()

/** The manifest, written last. The version is the commit plus the files' own hash, so a page never mixes two
 *  builds' modules, even two builds of one commit with local changes between them. */
function manifest(): Plugin {
  return {
    name: 'featherbase-modules-manifest',
    closeBundle() {
      const hash = createHash('sha256')
      for (const file of filesIn(MODULES_DIR).filter((file) => file !== MODULES_MANIFEST)) hash.update(file).update(readFileSync(join(MODULES_DIR, file)))
      const version = `${commit()}-${hash.digest('hex').slice(0, 8)}`
      const imports = Object.fromEntries(PLATFORM_MODULES.map((name) => [name, moduleFile(name)]))
      writeFileSync(join(MODULES_DIR, MODULES_MANIFEST), `${JSON.stringify({ version, imports, stylesheet: STYLESHEET }, null, 2)}\n`)
    },
  }
}

/** #1410: what a runtime page's frame loads besides the kit: the look kit's classes and its helper script. The kit's
 *  stylesheet already gives the reset, the tokens and the font, so only the classes are taken. */
function pageLook(): Plugin {
  return {
    name: 'featherbase-page-look',
    generateBundle() {
      const look = readFileSync(join(uiKit, 'look-kit/featherbase-look.css'), 'utf8')
      const from = look.indexOf('/* ==== 2.'), base = look.indexOf('/* ---- Base'), classes = look.indexOf('/* ---- The shell and the page'), font = look.indexOf('/* ==== 4.')
      if ([from, base, classes, font].some((at) => at < 0)) this.error('The look kit is laid out differently: featherbase-look.css needs its icon, base, class and font headings')
      this.emitFile({ type: 'asset', fileName: PAGE_LOOK.stylesheet, source: look.slice(from, base) + look.slice(classes, font) })
      this.emitFile({ type: 'asset', fileName: PAGE_LOOK.script, source: readFileSync(join(uiKit, 'look-kit/featherbase-look.js'), 'utf8') })
    },
  }
}

export default defineConfig({
  // Tailwind finds class names from here: the UI kit's own source, never the Admin's.
  root: uiKit,
  base: './',
  plugins: [react(), tailwindcss(), reactEntries(), pageLook(), manifest()],
  resolve: { dedupe: ['react', 'react-dom'] },
  logLevel: 'warn',
  build: {
    outDir: MODULES_DIR,
    emptyOutDir: true,
    target: 'es2022',
    modulePreload: false,
    rollupOptions: {
      input: {
        ...Object.fromEntries(PLATFORM_MODULES.map((name) => [moduleFile(name).replace(/\.js$/, ''), SOURCE[name] ?? `${VIRTUAL}${name}`])),
        'ui-kit-styles': join(uiKit, 'src/styles.css'),
        'page-frame': join(web, 'src/page-frame/main.ts'),
      },
      // Each module keeps every name it exports: a package imports them by name.
      preserveEntrySignatures: 'strict',
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (asset) => (asset.names?.some((name) => name.endsWith('.css')) ? STYLESHEET : 'assets/[name]-[hash][extname]'),
      },
    },
  },
})
