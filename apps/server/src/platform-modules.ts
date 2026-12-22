// ADR 0030 §4 ("way 3"): a package's screens get the platform's UI at run time.
//
// A package's build leaves React, @featherbase/ui-kit and @featherbase/sdk out (the preset,
// packages/sdk/vite.mjs). The platform builds one module for each of those names
// (apps/web/vite.modules.config.ts, into apps/web/dist-modules) and this module:
//   - serves them under /featherbase/modules/<version>/, the version being the build's own (the
//     platform's commit and the files' hash), so they are cached for good and one page never mixes
//     two builds' modules;
//   - writes into a package's index.html, first in its head, an import map that points each name at
//     those modules, and the platform's stylesheet, once, in a cascade layer declared before the
//     package's own, so whatever the package writes wins over it.
// One copy, shared with the platform's own screens: a UI fix reaches every package at the next
// deploy, with no rebuild.
import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context, Hono } from 'hono'

/** Where the modules are served. On an address that opens a package this is served too (instance-addresses.ts). */
export const MODULES_ROUTE = '/featherbase/modules'
/** The file the modules build writes last (apps/web/vite.modules.config.ts). */
export const MODULES_MANIFEST = 'featherbase-modules.json'
/** The cascade layer the platform's stylesheet sits in, below every layer a package declares. */
export const PLATFORM_LAYER = 'featherbase'

// (The '' arm is the web suite's, which imports index.ts, and so this, under jsdom.)
const builtModules = import.meta.url.startsWith('file:') ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../web/dist-modules') : ''

export interface ModulesManifest {
  /** The build's version: in every module's address. */
  version: string
  /** Each name a package imports, and its module's file. */
  imports: Record<string, string>
  /** The platform's stylesheet's file. */
  stylesheet: string
}

const VERSION = /^[A-Za-z0-9._-]{1,64}$/
const FILE = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/
/** A path inside the built folder: plain names, none starting with a dot (so no `..`). */
const inside = (file: unknown): file is string => typeof file === 'string' && FILE.test(file) && !file.split('/').some((part) => part.startsWith('.'))

function parseManifest(text: string): ModulesManifest | null {
  const value = JSON.parse(text) as Partial<ModulesManifest>
  const files = [value.stylesheet, ...Object.values(value.imports ?? {})]
  if (typeof value.version !== 'string' || !VERSION.test(value.version)) return null
  if (!value.imports || !files.every(inside)) return null
  return { version: value.version, imports: { ...value.imports }, stylesheet: value.stylesheet! }
}

let read: { dir: string; mtimeMs: number; manifest: ModulesManifest | null } | null = null
/** The built modules' manifest, or null when they are not built. Read again when the build rewrites it
 *  (`build:modules --watch` in dev), so a running server follows the files on disk. */
export function modulesManifest(dir: string = builtModules): ModulesManifest | null {
  if (!dir) return null
  let mtimeMs: number
  try { mtimeMs = statSync(path.join(dir, MODULES_MANIFEST)).mtimeMs } catch { return null }
  if (read?.dir === dir && read.mtimeMs === mtimeMs) return read.manifest
  let manifest: ModulesManifest | null = null
  try { manifest = parseManifest(readFileSync(path.join(dir, MODULES_MANIFEST), 'utf8')) } catch { manifest = null }
  read = { dir, mtimeMs, manifest }
  return manifest
}

const moduleAddress = (version: string, file: string) => `${MODULES_ROUTE}/${version}/${file}`

/** The import map and the stylesheet, as the markup that goes first in a package's head. */
export function platformModulesMarkup(manifest: ModulesManifest): string {
  const imports = Object.fromEntries(Object.entries(manifest.imports).map(([name, file]) => [name, moduleAddress(manifest.version, file)]))
  // `<` can't end the script early, whatever a name holds.
  const map = JSON.stringify({ imports }).replace(/</g, '\\u003c')
  // Declaring the layer first puts it below the layers the package's own stylesheet declares later,
  // and anything the package writes outside a layer wins over every layer.
  const styles = `@layer ${PLATFORM_LAYER};@import url("${moduleAddress(manifest.version, manifest.stylesheet)}") layer(${PLATFORM_LAYER});`
  return `<script type="importmap">${map}</script><style data-featherbase-platform>${styles}</style>`
}

/** A package's served index.html with the platform's modules: the markup first in its head, ahead of every
 *  module script (the shared bar's included), as an import map must be. Unchanged when the modules are not built. */
export function withPlatformModules(html: string, manifest: ModulesManifest | null = modulesManifest()): string {
  if (!manifest) return html
  const markup = platformModulesMarkup(manifest)
  for (const opening of [/<head(?:\s[^>]*)?>/i, /<html(?:\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    if (opening.test(html)) return html.replace(opening, (match) => `${match}${markup}`)
  }
  return `${markup}${html}`
}

const TYPES: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
}

/** Answers GET /featherbase/modules/<version>/<file> from the built modules. Another version's address is not
 *  found: a page holds one build's modules, never a mix. Public: it is the platform's own code. */
export function servePlatformModules(app: Hono<any>, dir: string = builtModules): void {
  app.get(`${MODULES_ROUTE}/:version/*`, (c: Context) => {
    const manifest = modulesManifest(dir)
    const version = c.req.param('version')
    if (!manifest || version !== manifest.version) return c.notFound()
    let file: string
    try { file = decodeURIComponent(c.req.path.slice(moduleAddress(version, '').length)) } catch { return c.notFound() }
    if (!inside(file)) return c.notFound()
    const type = TYPES[path.extname(file)]
    if (!type) return c.notFound()
    let bytes: Buffer
    try { bytes = readFileSync(path.join(dir, file)) } catch { return c.notFound() }
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': type,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  })
}
