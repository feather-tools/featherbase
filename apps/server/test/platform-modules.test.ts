// ADR 0030 §4: a package's page imports React, @featherbase/ui-kit and @featherbase/sdk by name, and the
// platform answers each name at run time. The server writes the import map and the platform's stylesheet
// into the page, and serves the modules under their build's version.
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Hono } from 'hono'
import { afterAll, describe, expect, test } from 'vitest'
import { composeRuntimeShell } from '../src/runtime-shell'
import { MODULES_MANIFEST, modulesManifest, servePlatformModules, withPlatformModules, type ModulesManifest } from '../src/platform-modules'
import { addressRedirect } from '../src/instance-addresses'
import { servePageFrame } from '../src/page-frame'
import { PAGE_FRAME } from 'shared'

const manifest: ModulesManifest = {
  version: 'abc123def456-0f0f0f0f',
  imports: { react: 'react.js', 'react/jsx-runtime': 'react-jsx-runtime.js', '@featherbase/ui-kit': 'ui-kit.js', '@featherbase/sdk': 'sdk.js' },
  stylesheet: 'ui-kit.css',
}

const dirs: string[] = []
function built(files: Record<string, string>, written: ModulesManifest | string = manifest) {
  const dir = mkdtempSync(path.join(tmpdir(), 'platform-modules-'))
  dirs.push(dir)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    writeFileSync(path.join(dir, file), text)
  }
  writeFileSync(path.join(dir, MODULES_MANIFEST), typeof written === 'string' ? written : JSON.stringify(written))
  return dir
}
afterAll(() => { for (const dir of dirs) rmSync(dir, { recursive: true, force: true }) })

const importMap = (html: string) => JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/)![1]) as { imports: Record<string, string> }

describe("a package's page", () => {
  test('maps each name to the module of this build, under its version', () => {
    const html = withPlatformModules('<!doctype html><html><head><title>Todo</title></head><body></body></html>', manifest)
    expect(importMap(html).imports).toEqual({
      react: '/featherbase/modules/abc123def456-0f0f0f0f/react.js',
      'react/jsx-runtime': '/featherbase/modules/abc123def456-0f0f0f0f/react-jsx-runtime.js',
      '@featherbase/ui-kit': '/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.js',
      '@featherbase/sdk': '/featherbase/modules/abc123def456-0f0f0f0f/sdk.js',
    })
  })

  test("loads the platform's stylesheet once, in a layer declared before any of the package's", () => {
    const html = withPlatformModules('<html><head><link rel="stylesheet" href="./assets/index.css"></head></html>', manifest)
    const style = html.match(/<style data-featherbase-platform>(.*?)<\/style>/)![1]
    expect(style).toBe('@layer featherbase;@import url("/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.css") layer(featherbase);')
    expect(html.match(/ui-kit\.css/g)).toHaveLength(1)
    expect(html.indexOf('data-featherbase-platform')).toBeLessThan(html.indexOf('./assets/index.css'))
  })

  test("the import map comes before every module script, the shared bar's included", () => {
    const shell = composeRuntimeShell('<html><head><script type="module" src="./assets/index.js"></script></head><body></body></html>', { name: 'todo', title: 'Todo' })
    const html = withPlatformModules(shell, manifest)
    const map = html.indexOf('<script type="importmap">')
    expect(map).toBeGreaterThan(-1)
    expect(map).toBeLessThan(html.indexOf('<script type="module"'))
    expect(html.indexOf('<head>')).toBeLessThan(map)
  })

  test('a document with no head gets them first in its <html>, or after its doctype', () => {
    expect(withPlatformModules('<html lang="en"><body></body></html>', manifest)).toMatch(/^<html lang="en"><script type="importmap">/)
    expect(withPlatformModules('<!DOCTYPE html><body></body>', manifest)).toMatch(/^<!DOCTYPE html><script type="importmap">/)
    expect(withPlatformModules('<body></body>', manifest)).toMatch(/^<script type="importmap">/)
  })

  test('is served as it is when the modules are not built', () => {
    expect(withPlatformModules('<html><head></head></html>', null)).toBe('<html><head></head></html>')
    expect(modulesManifest(path.join(tmpdir(), 'no-such-modules-folder'))).toBeNull()
  })

  test('a manifest naming a file outside its folder is not read', () => {
    const dir = built({}, { ...manifest, imports: { react: '../../etc/passwd' } })
    expect(modulesManifest(dir)).toBeNull()
  })

  test('a manifest that is not JSON, or whose version could not be part of an address, is not read', () => {
    expect(modulesManifest(built({}, '{ "version":'))).toBeNull()
    expect(modulesManifest(built({}, { ...manifest, version: 'a/b' }))).toBeNull()
  })

  test('no folder of modules, as under the web suite, is modules not built', () => {
    expect(modulesManifest('')).toBeNull()
  })
})

describe('the document a page somebody wrote is drawn in', () => {
  test('loads the platform by name and its own script and look, all from this build, and holds nothing of anyone\'s', async () => {
    const app = new Hono()
    servePageFrame(app, built({}))
    const answer = await app.request(`http://featherbase.test${PAGE_FRAME}`)
    expect([answer.status, answer.headers.get('cache-control')]).toEqual([200, 'no-cache'])
    const html = await answer.text()
    expect(importMap(html).imports['@featherbase/ui-kit']).toBe('/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.js')
    expect(html).toContain('<script type="module" src="/featherbase/modules/abc123def456-0f0f0f0f/page-frame.js"></script>')
    // The look sits above the kit's own layer, so the import map and the kit's stylesheet come first.
    expect(html.indexOf('page-look.css')).toBeGreaterThan(html.indexOf('data-featherbase-platform'))
    expect(html).toContain('<body></body>')
  })

  test('says what to run when the modules are not built', async () => {
    const app = new Hono()
    servePageFrame(app, path.join(tmpdir(), 'no-such-modules-folder'))
    const answer = await app.request(`http://featherbase.test${PAGE_FRAME}`)
    expect([answer.status, await answer.text()]).toEqual([503, expect.stringContaining('build:modules')])
  })
})

describe('the modules', () => {
  const dir = built({ 'ui-kit.js': 'export const Button = 1', 'chunks/react-x1.js': 'export {}', 'ui-kit.css': 'body{}', 'assets/inter.woff2': 'font' })
  const app = new Hono()
  servePlatformModules(app, dir)
  const get = (address: string) => app.request(`http://featherbase.test${address}`)

  test("are served under their build's version, cached for good", async () => {
    const answer = await get('/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.js')
    expect(answer.status).toBe(200)
    expect(answer.headers.get('content-type')).toBe('text/javascript')
    expect(answer.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(await answer.text()).toBe('export const Button = 1')
    expect((await get('/featherbase/modules/abc123def456-0f0f0f0f/chunks/react-x1.js')).status).toBe(200)
    expect((await get('/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.css')).headers.get('content-type')).toBe('text/css')
    expect((await get('/featherbase/modules/abc123def456-0f0f0f0f/assets/inter.woff2')).headers.get('content-type')).toBe('font/woff2')
  })

  test("another build's version is not found: a page never mixes two builds", async () => {
    expect((await get('/featherbase/modules/0000000000-00000000/ui-kit.js')).status).toBe(404)
  })

  test('nothing outside the built folder is served', async () => {
    for (const address of ['/featherbase/modules/abc123def456-0f0f0f0f/../platform-modules.test.ts', '/featherbase/modules/abc123def456-0f0f0f0f/%2e%2e/x.js', '/featherbase/modules/abc123def456-0f0f0f0f/.hidden.js', '/featherbase/modules/abc123def456-0f0f0f0f/%E0%A4%A.js', '/featherbase/modules/abc123def456-0f0f0f0f/missing.js', '/featherbase/modules/abc123def456-0f0f0f0f/notes.txt'])
      expect((await get(address)).status, address).toBe(404)
  })

  test('a rebuilt manifest is read again: the running server follows the files on disk', async () => {
    const watched = built({ 'ui-kit.js': 'v1' })
    expect(modulesManifest(watched)?.version).toBe('abc123def456-0f0f0f0f')
    writeFileSync(path.join(watched, MODULES_MANIFEST), JSON.stringify({ ...manifest, version: 'abc123def456-11111111' }))
    utimesSync(path.join(watched, MODULES_MANIFEST), new Date(), new Date(Date.now() + 5000))
    expect(modulesManifest(watched)?.version).toBe('abc123def456-11111111')
  })

  test("are served on an address that opens a package, which sends other Featherbase pages to the package's root", () => {
    const entry = { address: 'todo.example.test', opens: 'todo' } as Parameters<typeof addressRedirect>[0]
    expect(addressRedirect(entry, '/featherbase/modules/abc123def456-0f0f0f0f/ui-kit.js')).toBeNull()
    expect(addressRedirect(entry, '/featherbase/admin')).toBe('/todo/')
  })
})
